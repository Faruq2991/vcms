"""
Commands for whoever runs the server. They need shell access to it, and are not
reachable over the web.

  docker compose exec backend python -m app.manage reset-two-factor EMAIL
  docker compose exec -it backend python -m app.manage set-password EMAIL
"""
import getpass
import sys

from app.core.security import hash_password
from app.database import SessionLocal
from app.models import audit_log, billing, document, email_token, financials, issue, organisation, shipment, user, webhook  # noqa: F401
from app.models.user import User
from app.schemas.user import check_password
from app.services.audit_service import log_action
from app.services.two_factor import turn_off


def main(args: list) -> int:
    if len(args) != 2 or args[0] not in ("reset-two-factor", "set-password"):
        print(__doc__)
        return 2
    command, email = args[0], args[1].lower()
    with SessionLocal() as db:
        target = db.query(User).filter(User.email == email).first()
        if target is None:
            print("No account with that email")
            return 1
        if command == "reset-two-factor":
            turn_off(target)
        else:
            try:
                target.hashed_password = hash_password(check_password(getpass.getpass("New password: ")))
            except ValueError as exc:
                print(exc)
                return 1
        target.token_version += 1  # signs the account out everywhere
        log_action(db, f"server.{command}", "user", entity_id=target.id, organisation_id=target.organisation_id)
        db.commit()
    print("Done")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
