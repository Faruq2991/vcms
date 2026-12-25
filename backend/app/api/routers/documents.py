"""
Documents router — upload and retrieve documents for a vehicle.
Files are validated (type + size) before saving.
"""
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.security import get_client_ip, get_current_user, require_staff_or_admin
from app.database import get_db
from app.models.document import Document, DocumentType
from app.models.vehicle import Vehicle
from app.models.user import User
from app.models.webhook import WebhookEvent
from app.schemas.document import DocumentOut
from app.services.audit_service import log_action
from app.services.file_service import get_file_path, save_upload
from app.services.webhook_service import dispatch_event

router = APIRouter(prefix="/vehicles/{vehicle_id}/documents", tags=["documents"])


def _get_vehicle_or_404(vehicle_id: int, db: Session) -> Vehicle:
    vehicle = db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Vehicle not found")
    return vehicle


@router.get("", response_model=List[DocumentOut])
def list_documents(
    vehicle_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    _get_vehicle_or_404(vehicle_id, db)
    return db.query(Document).filter(Document.vehicle_id == vehicle_id).order_by(Document.created_at.desc()).all()


@router.post("", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    vehicle_id: int,
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile,
    doc_type: DocumentType = Form(...),
    notes: str = Form(""),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    vehicle = _get_vehicle_or_404(vehicle_id, db)

    file_meta = await save_upload(file, subfolder=f"vehicle_{vehicle_id}")

    doc = Document(
        vehicle_id=vehicle_id,
        doc_type=doc_type,
        filename=file_meta["filename"],
        stored_filename=file_meta["stored_filename"],
        file_path=file_meta["file_path"],
        mime_type=file_meta["mime_type"],
        file_size_bytes=file_meta["file_size_bytes"],
        notes=notes or None,
        uploaded_by_id=current_user.id,
    )
    db.add(doc)
    log_action(
        db, "document.uploaded", "document",
        entity_id=None, vehicle_id=vehicle_id,
        user=current_user, ip_address=get_client_ip(request),
        changes={"doc_type": doc_type.value, "filename": file.filename},
    )
    db.commit()
    db.refresh(doc)

    background_tasks.add_task(
        dispatch_event, db, WebhookEvent.DOCUMENT_UPLOADED,
        {"vehicle_id": vehicle_id, "vin": vehicle.vin, "doc_type": doc_type.value}
    )

    return doc


@router.get("/{doc_id}/download")
def download_document(
    vehicle_id: int,
    doc_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    doc = db.query(Document).filter(
        Document.id == doc_id,
        Document.vehicle_id == vehicle_id
    ).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    file_path = get_file_path(doc.file_path)
    if not file_path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found on disk")

    return FileResponse(
        path=str(file_path),
        filename=doc.filename,
        media_type=doc.mime_type or "application/octet-stream",
    )


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    vehicle_id: int,
    doc_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_staff_or_admin),
):
    doc = db.query(Document).filter(
        Document.id == doc_id,
        Document.vehicle_id == vehicle_id
    ).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    log_action(
        db, "document.deleted", "document",
        vehicle_id=vehicle_id, user=current_user, ip_address=get_client_ip(request),
        changes={"filename": doc.filename}
    )
    db.delete(doc)
    db.commit()
