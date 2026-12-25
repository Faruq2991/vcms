"""clearing stages with history, and PAAR for containers

Old statuses are matched to the new stages. "Customs hold" is not a stage any
more: those shipments move to Examination, with the hold noted in their history.

Revision ID: 0006
Revises: 0005
"""
import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

# old status -> (new stage, how it was labelled)
MAPPING = {
    "ARRIVED": ("arrived", "Arrived"), "UNDER_INSPECTION": ("examination", "Under inspection"),
    "CUSTOMS_HOLD": ("examination", "Customs hold"), "CLEARED": ("released", "Cleared"),
    "RELEASED": ("released", "Released"), "DELIVERED": ("picked_up", "Delivered"),
}


def upgrade() -> None:
    op.add_column("shipments", sa.Column("paar_number", sa.String(50)))
    op.add_column("shipments", sa.Column("stage", sa.String(20)))
    op.alter_column("shipments", "status_changed_at", new_column_name="stage_changed_at")
    op.create_table(
        "stage_history",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("shipment_id", sa.Integer(), sa.ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("from_stage", sa.String(20)),
        sa.Column("to_stage", sa.String(20), nullable=False),
        sa.Column("reason", sa.String(500)),
        sa.Column("changed_by_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=False),
    )
    for old, (stage, label) in MAPPING.items():
        op.execute(f"UPDATE shipments SET stage = '{stage}' WHERE status::text = '{old}'")
        op.execute(f"""
            INSERT INTO stage_history (organisation_id, shipment_id, to_stage, reason, changed_at)
            SELECT organisation_id, id, '{stage}', 'Was marked "{label}" before stages were introduced', stage_changed_at
            FROM shipments WHERE status::text = '{old}' ORDER BY id
        """)
    op.alter_column("shipments", "stage", nullable=False)
    op.drop_column("shipments", "status")
    op.execute("DROP TYPE shipmentstatus")
    op.create_index("ix_shipments_stage", "shipments", ["stage"])
    for col in ("organisation_id", "shipment_id"):
        op.create_index(f"ix_stage_history_{col}", "stage_history", [col])
    op.execute("""
        UPDATE webhooks SET events = replace(replace(events::text,
            '"shipment.status_changed"', '"shipment.stage_changed"'), '"shipment.delivered"', '"shipment.picked_up"')::json
    """)


def downgrade() -> None:
    raise NotImplementedError("Restore a backup to go back: the new stages don't fit the old statuses")
