"""in transit stage, with PAAR on its own track beside it

PAAR used to be two stages before arrival. It can run while the ship is still at
sea, or finish after it lands, so it is now separate from where the cargo is.

- At a PAAR stage: now in transit, with that PAAR status.
- "Arrived" with an arrival date still to come: now in transit.
- Other containers have passed the old PAAR stages, so their PAAR counts as approved,
  unless the last thing recorded was that it had only been applied for.

Revision ID: 0010
Revises: 0009
"""
import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"
branch_labels = None
depends_on = None

PAAR = "('paar_applied', 'paar_approved')"
TODAY = "(now() AT TIME ZONE 'Africa/Lagos')::date"


def upgrade() -> None:
    op.add_column("shipments", sa.Column("paar_status", sa.String(20)))
    op.add_column("shipments", sa.Column("paar_changed_at", sa.DateTime(timezone=True)))

    op.execute(f"""
        UPDATE shipments s SET
            paar_status = CASE
                WHEN s.stage = 'paar_applied' THEN 'applied'
                WHEN s.stage = 'arrived' AND (SELECT h.to_stage FROM stage_history h WHERE h.shipment_id = s.id AND h.to_stage IN {PAAR}
                                              ORDER BY h.id DESC LIMIT 1) = 'paar_applied' THEN 'applied'
                ELSE 'approved' END,
            paar_changed_at = (SELECT h.changed_at FROM stage_history h WHERE h.shipment_id = s.id AND h.to_stage IN {PAAR} ORDER BY h.id DESC LIMIT 1)
        WHERE EXISTS (SELECT 1 FROM containers c WHERE c.shipment_id = s.id)
    """)

    # Entering the PAAR stages from anywhere else meant being on the way
    op.execute(f"""
        INSERT INTO stage_history (organisation_id, shipment_id, from_stage, to_stage, reason, changed_by_id, changed_at)
        SELECT organisation_id, shipment_id, from_stage, 'in_transit', reason, changed_by_id, changed_at
        FROM stage_history WHERE to_stage IN {PAAR} AND (from_stage IS NULL OR from_stage NOT IN {PAAR}) ORDER BY id
    """)
    op.execute(f"UPDATE stage_history SET from_stage = NULL, reason = NULL WHERE to_stage IN {PAAR} AND from_stage NOT IN {PAAR}")
    op.execute(f"UPDATE stage_history SET from_stage = 'in_transit' WHERE from_stage IN {PAAR} AND to_stage NOT IN {PAAR}")
    op.execute(f"""
        UPDATE shipments s SET stage = 'in_transit',
            stage_changed_at = coalesce((SELECT max(h.changed_at) FROM stage_history h WHERE h.shipment_id = s.id AND h.to_stage = 'in_transit'), s.stage_changed_at)
        WHERE s.stage IN {PAAR}
    """)

    op.execute(f"""
        INSERT INTO stage_history (organisation_id, shipment_id, from_stage, to_stage, reason, changed_at)
        SELECT organisation_id, id, 'arrived', 'in_transit', 'Was marked "Arrived" with an arrival date still to come', now()
        FROM shipments WHERE stage = 'arrived' AND arrival_date > {TODAY} ORDER BY id
    """)
    op.execute(f"UPDATE shipments SET stage = 'in_transit', stage_changed_at = now() WHERE stage = 'arrived' AND arrival_date > {TODAY}")


def downgrade() -> None:
    raise NotImplementedError("Restore a backup to go back")
