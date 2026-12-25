"""shipments are assigned to a team member

Staff now see only their own jobs, so jobs a staff member added are given to
them. Everything else starts unassigned, for an owner or manager to hand out.

Revision ID: 0007
Revises: 0006
"""
import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shipments", sa.Column("assigned_to_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")))
    op.create_index("ix_shipments_assigned_to_id", "shipments", ["assigned_to_id"])
    op.execute("""
        UPDATE shipments s SET assigned_to_id = u.id
        FROM audit_logs a JOIN users u ON u.id = a.user_id
        WHERE a.shipment_id = s.id AND a.action IN ('shipment.created', 'vehicle.created')
          AND u.role::text = 'STAFF' AND u.is_active AND u.organisation_id = s.organisation_id
    """)


def downgrade() -> None:
    op.drop_column("shipments", "assigned_to_id")
