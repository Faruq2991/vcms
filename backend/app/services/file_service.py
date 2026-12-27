"""
File storage — local disk, or any S3-compatible bucket when S3_BUCKET is set.

Upload checks: declared type allow-list, size limit, the file's real leading
bytes must match its type, and the stored name is a random UUID (the original
name is only kept as metadata, so it can never touch the filesystem).
"""
import logging
import uuid
from pathlib import Path
from typing import Iterable

from fastapi import HTTPException, UploadFile, status

from app.config import get_settings

logger = logging.getLogger("uvicorn.error")
settings = get_settings()

# mime type -> (allowed extension(s), accepted leading bytes)
_SIGNATURES = {
    "application/pdf": ((".pdf",), (b"%PDF-",)),
    "image/jpeg": ((".jpg", ".jpeg"), (b"\xff\xd8\xff",)),
    "image/png": ((".png",), (b"\x89PNG\r\n\x1a\n",)),
    "image/webp": ((".webp",), (b"RIFF",)),
    "application/msword": ((".doc",), (b"\xd0\xcf\x11\xe0",)),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ((".docx",), (b"PK\x03\x04",)),
}


def _bad(detail: str, code: int = status.HTTP_400_BAD_REQUEST) -> HTTPException:
    return HTTPException(status_code=code, detail=detail)


async def save_upload(file: UploadFile, subfolder: str = "") -> dict:
    sig = _SIGNATURES.get(file.content_type or "")
    if sig is None:
        raise _bad(f"File type '{file.content_type}' is not allowed")
    exts, magics = sig

    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    content = await file.read(max_bytes + 1)  # never buffer more than the limit
    if len(content) > max_bytes:
        raise _bad(f"File exceeds maximum size of {settings.MAX_UPLOAD_SIZE_MB}MB", status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)

    ext = Path(file.filename or "").suffix.lower()
    if ext not in exts or not any(content.startswith(m) for m in magics):
        raise _bad("File contents do not match the declared type")

    stored_name = f"{uuid.uuid4().hex}{exts[0]}"
    if settings.S3_BUCKET:
        key = await _save_to_s3(content, stored_name, subfolder, file.content_type)
    else:
        key = _save_to_disk(content, stored_name, subfolder)

    return {
        "filename": (Path(file.filename or "upload").name)[:255],
        "stored_filename": stored_name,
        "file_path": key,
        "mime_type": file.content_type,
        "file_size_bytes": len(content),
    }


def _save_to_disk(content: bytes, stored_name: str, subfolder: str) -> str:
    upload_dir = Path(settings.UPLOAD_DIR) / subfolder
    upload_dir.mkdir(parents=True, exist_ok=True)
    path = upload_dir / stored_name
    path.write_bytes(content)
    return str(path)


async def _save_to_s3(content: bytes, stored_name: str, subfolder: str, content_type: str) -> str:
    import boto3
    key = f"{subfolder}/{stored_name}" if subfolder else stored_name
    s3 = boto3.client(
        "s3",
        endpoint_url=settings.S3_ENDPOINT or None,
        aws_access_key_id=settings.S3_ACCESS_KEY,
        aws_secret_access_key=settings.S3_SECRET_KEY,
        region_name=settings.S3_REGION,
    )
    s3.put_object(Bucket=settings.S3_BUCKET, Key=key, Body=content, ContentType=content_type)
    return key


def get_file_path(stored_path: str) -> Path:
    """Resolve a stored path, refusing anything outside the upload directory."""
    base = Path(settings.UPLOAD_DIR).resolve()
    p = Path(stored_path)
    p = (p if p.is_absolute() else base / p).resolve()
    if not p.is_relative_to(base):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    return p


def remove_files(stored_paths: Iterable[str]) -> None:
    """
    Delete papers from the disk. Call it after the records are gone from the database, so a failed
    save never leaves a record without its file. A file that can't be removed is logged, not fatal.
    """
    for stored_path in stored_paths:
        try:
            get_file_path(stored_path).unlink(missing_ok=True)
        except (HTTPException, OSError) as exc:
            logger.error("Could not remove a deleted paper (%s): %s", stored_path, exc)
