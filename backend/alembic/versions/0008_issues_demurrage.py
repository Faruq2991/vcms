"""issues, free days per container, and more document types

Shipments that were on "Customs hold" and haven't moved since get an open issue,
so the hold isn't lost.

Revision ID: 0008
Revises: 0007
"""
import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "issues",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("shipment_id", sa.Integer(), sa.ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("type", sa.String(30), nullable=False),
        sa.Column("notes", sa.Text()),
        sa.Column("handler_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("opened_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("closed_at", sa.DateTime(timezone=True)),
        sa.Column("resolution", sa.Text()),
    )
    for col in ("organisation_id", "shipment_id"):
        op.create_index(f"ix_issues_{col}", "issues", [col])
    op.add_column("containers", sa.Column("free_days", sa.Integer()))
    op.add_column("containers", sa.Column("free_days_start", sa.Date()))
    op.add_column("documents", sa.Column("issue_id", sa.Integer(), sa.ForeignKey("issues.id", ondelete="SET NULL")))
    op.create_index("ix_documents_issue_id", "documents", ["issue_id"])
    for name in ("FORM_M", "COMMERCIAL_INVOICE", "PAAR"):
        op.execute(f"ALTER TYPE documenttype ADD VALUE IF NOT EXISTS '{name}'")
    op.execute("""
        INSERT INTO issues (organisation_id, shipment_id, type, notes, opened_at)
        SELECT s.organisation_id, s.id, 'other', 'Was marked "Customs hold". Choose the right type and add what is known.', s.stage_changed_at
        FROM shipments s
        WHERE s.stage = 'examination'
          AND (SELECT h.reason FROM stage_history h WHERE h.shipment_id = s.id ORDER BY h.id DESC LIMIT 1) LIKE 'Was marked "Customs hold"%'
    """)


def downgrade() -> None:
    raise NotImplementedError("Restore a backup to go back")
