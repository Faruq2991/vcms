"""
Documents — scoped to the caller's organisation via the parent shipment.
Staff+ upload; managers+ delete.
"""
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.security import current_member, get_client_ip, require_manager, writes_need_live_plan
from app.core.tenancy import get_owned
from app.database import db_session
from app.models.document import Document, DocumentType
from app.models.user import User
from app.models.shipment import Shipment
from app.models.webhook import WebhookEvent
from app.schemas.document import DocumentOut
from app.services.audit_service import log_action
from app.services.file_service import get_file_path, remove_files, save_upload
from app.services.webhook_service import dispatch_event, shipment_ref

router = APIRouter(prefix="/shipments/{shipment_id}/documents", tags=["documents"], dependencies=[Depends(writes_need_live_plan)])


def _get_doc(db: Session, shipment_id: int, doc_id: int, user: User) -> Document:
    get_owned(db, Shipment, shipment_id, user, "Shipment")  # staff: only if the job is theirs
    doc = db.query(Document).filter(
        Document.id == doc_id, Document.shipment_id == shipment_id,
        Document.organisation_id == user.organisation_id,
    ).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    return doc


@router.get("", response_model=List[DocumentOut])
def list_documents(shipment_id: int, db: Session = db_session, user: User = Depends(current_member)):
    get_owned(db, Shipment, shipment_id, user, "Shipment")
    return db.query(Document).filter(
        Document.shipment_id == shipment_id, Document.organisation_id == user.organisation_id
    ).order_by(Document.created_at.desc()).all()


@router.post("", response_model=DocumentOut, status_code=status.HTTP_201_CREATED)
async def upload_document(
    shipment_id: int, request: Request, background_tasks: BackgroundTasks, file: UploadFile,
    doc_type: DocumentType = Form(...), notes: str = Form("", max_length=2000), issue_id: Optional[int] = Form(None),
    db: Session = db_session, user: User = Depends(current_member),
):
    shipment = get_owned(db, Shipment, shipment_id, user, "Shipment")
    if issue_id is not None and not any(i.id == issue_id for i in shipment.issues):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Issue not found")
    meta = await save_upload(file, subfolder=f"org_{user.organisation_id}/shipment_{shipment_id}")

    doc = Document(
        organisation_id=user.organisation_id, shipment_id=shipment_id, issue_id=issue_id, doc_type=doc_type,
        filename=meta["filename"], stored_filename=meta["stored_filename"], file_path=meta["file_path"],
        mime_type=meta["mime_type"], file_size_bytes=meta["file_size_bytes"],
        notes=notes or None, uploaded_by_id=user.id,
    )
    db.add(doc)
    log_action(db, "document.uploaded", "document", shipment_id=shipment_id, user=user,
               ip_address=get_client_ip(request),
               changes={"doc_type": doc_type.value, "filename": meta["filename"]})
    db.commit()
    db.refresh(doc)

    background_tasks.add_task(dispatch_event, user.organisation_id, WebhookEvent.DOCUMENT_UPLOADED,
                              {**shipment_ref(shipment), "doc_type": doc_type.value})
    return doc


@router.get("/{doc_id}/download")
def download_document(shipment_id: int, doc_id: int, db: Session = db_session, user: User = Depends(current_member)):
    doc = _get_doc(db, shipment_id, doc_id, user)
    path = get_file_path(doc.file_path)
    if not path.exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
    return FileResponse(path=str(path), filename=doc.filename,
                        media_type=doc.mime_type or "application/octet-stream")


@router.delete("/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_document(
    shipment_id: int, doc_id: int, request: Request,
    db: Session = db_session, user: User = Depends(require_manager),
):
    doc = _get_doc(db, shipment_id, doc_id, user)
    log_action(db, "document.deleted", "document", shipment_id=shipment_id, user=user,
               ip_address=get_client_ip(request), changes={"filename": doc.filename})
    path = doc.file_path
    db.delete(doc)
    db.commit()
    remove_files([path])
