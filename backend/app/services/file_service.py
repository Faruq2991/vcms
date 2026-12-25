"""
File storage service — abstracts local disk and S3-compatible storage.
In production, set S3_BUCKET in .env to switch from local to S3.
"""
import os
import uuid
from pathlib import Path
from typing import Optional

from fastapi import HTTPException, UploadFile, status

from app.config import get_settings

settings = get_settings()

ALLOWED_MIME_TYPES = {
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
}


def _safe_filename(original: str) -> str:
    """Generate a UUID-based filename to prevent path traversal attacks."""
    ext = Path(original).suffix.lower()
    # Only allow safe extensions
    allowed_exts = {".pdf", ".jpg", ".jpeg", ".png", ".webp", ".doc", ".docx"}
    if ext not in allowed_exts:
        ext = ""
    return f"{uuid.uuid4().hex}{ext}"


async def save_upload(file: UploadFile, subfolder: str = "") -> dict:
    """
    Save an uploaded file and return metadata.
    Validates size and MIME type before saving.
    """
    # Validate MIME type
    if file.content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File type '{file.content_type}' is not allowed",
        )

    # Read content
    content = await file.read()

    # Validate size
    max_bytes = settings.MAX_UPLOAD_SIZE_MB * 1024 * 1024
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum size of {settings.MAX_UPLOAD_SIZE_MB}MB",
        )

    stored_name = _safe_filename(file.filename or "upload")

    if settings.S3_BUCKET:
        file_path = await _save_to_s3(content, stored_name, subfolder, file.content_type)
    else:
        file_path = _save_to_disk(content, stored_name, subfolder)

    return {
        "filename": file.filename,
        "stored_filename": stored_name,
        "file_path": file_path,
        "mime_type": file.content_type,
        "file_size_bytes": len(content),
    }


def _save_to_disk(content: bytes, stored_name: str, subfolder: str) -> str:
    upload_dir = Path(settings.UPLOAD_DIR) / subfolder
    upload_dir.mkdir(parents=True, exist_ok=True)
    file_path = upload_dir / stored_name
    file_path.write_bytes(content)
    return str(file_path)


async def _save_to_s3(content: bytes, stored_name: str, subfolder: str, content_type: str) -> str:
    import boto3
    s3_key = f"{subfolder}/{stored_name}" if subfolder else stored_name
    s3 = boto3.client(
        "s3",
        endpoint_url=settings.S3_ENDPOINT or None,
        aws_access_key_id=settings.S3_ACCESS_KEY,
        aws_secret_access_key=settings.S3_SECRET_KEY,
        region_name=settings.S3_REGION,
    )
    s3.put_object(
        Bucket=settings.S3_BUCKET,
        Key=s3_key,
        Body=content,
        ContentType=content_type,
    )
    return s3_key


def get_file_path(stored_path: str) -> Path:
    """Resolve a stored path to an absolute local path."""
    p = Path(stored_path)
    if p.is_absolute():
        return p
    return Path(settings.UPLOAD_DIR) / stored_path
