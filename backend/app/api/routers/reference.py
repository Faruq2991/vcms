"""Lists used to fill in forms."""
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.security import current_member
from app.core.tenancy import visible_shipments
from app.database import get_db
from app.models.shipment import Shipment
from app.models.user import User
from app.reference.ports import PORTS

router = APIRouter(prefix="/reference", tags=["reference"])


@router.get("/ports")
def list_ports(db: Session = Depends(get_db), user: User = Depends(current_member)):
    """Every port with its terminals, plus other terminals this organisation has typed in before."""
    used: dict = {}
    for port, terminal in db.query(Shipment.port, Shipment.terminal).filter(
            visible_shipments(user), Shipment.terminal.isnot(None)).distinct():
        used.setdefault(port, set()).add(terminal)
    return [{
        "group": group, "name": name, "terminals": terminals, "bonded": bonded,
        "yours": sorted(used.get(name, set()) - set(terminals) - set(bonded)),
    } for group, name, terminals, bonded in PORTS]
