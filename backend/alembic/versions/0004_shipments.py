"""shipments that hold vehicles, containers, or both

The old "vehicles" table becomes "shipments", so ids, documents, costs and
payments all stay attached. Car and container details move to
their own tables, so one shipment can hold several of each.

Revision ID: 0004
Revises: 0003
"""
import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

TIN_CAN = "Tin Can Island Port"
# What people typed in the old free-text port box -> (port, terminal)
OLD_PORTS = {
    "ptml": (TIN_CAN, "PTML (Ports and Terminal Multiservices)"),
    "five star": (TIN_CAN, "Five Star Logistics"), "fivestar": (TIN_CAN, "Five Star Logistics"),
    "5 star": (TIN_CAN, "Five Star Logistics"), "five star logistics": (TIN_CAN, "Five Star Logistics"),
    "tict": (TIN_CAN, "TICT (Tin Can Island Container Terminal)"),
    "tin can": (TIN_CAN, None), "tincan": (TIN_CAN, None), "tin can island": (TIN_CAN, None),
    "apapa": ("Apapa Port (Lagos Port Complex)", None), "apapa port": ("Apapa Port (Lagos Port Complex)", None),
    "lekki": ("Lekki Deep Sea Port", None), "onne": ("Onne Port", None),
    "port harcourt": ("Port Harcourt Port (Rivers Port)", None),
    "warri": ("Warri Port (Delta Port)", None), "calabar": ("Calabar Port", None),
}


def upgrade() -> None:
    # 1. The old table becomes shipments
    op.rename_table("vehicles", "shipments")
    op.execute("ALTER SEQUENCE vehicles_id_seq RENAME TO shipments_id_seq")
    op.execute("ALTER INDEX vehicles_pkey RENAME TO shipments_pkey")
    op.execute("ALTER TYPE vehiclestatus RENAME TO shipmentstatus")
    for col in ("id", "organisation_id", "bl_number"):
        op.execute(f"ALTER INDEX ix_vehicles_{col} RENAME TO ix_shipments_{col}")
    op.execute("ALTER TABLE shipments RENAME CONSTRAINT vehicles_organisation_id_fkey TO shipments_organisation_id_fkey")
    op.add_column("shipments", sa.Column("status_changed_at", sa.DateTime(timezone=True), server_default=sa.func.now()))
    op.execute("UPDATE shipments SET status_changed_at = COALESCE(updated_at, created_at, now())")
    op.alter_column("shipments", "status_changed_at", nullable=False)
    for col in ("arrival_date", "expected_delivery"):
        op.alter_column("shipments", col, type_=sa.Date(), postgresql_using=f"({col} AT TIME ZONE 'UTC')::date")

    # 2. Containers and cars move to their own tables
    op.create_table(
        "containers",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("shipment_id", sa.Integer(), sa.ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("number", sa.String(50), nullable=False),
        sa.Column("size", sa.String(10)),
        sa.Column("cargo_description", sa.Text()),
    )
    op.execute("""
        INSERT INTO containers (organisation_id, shipment_id, number)
        SELECT organisation_id, id, trim(container_number) FROM shipments WHERE trim(container_number) <> '' ORDER BY id
    """)
    for col in ("organisation_id", "shipment_id", "number"):
        op.create_index(f"ix_containers_{col}", "containers", [col])
    op.create_table(
        "vehicles",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("organisation_id", sa.Integer(), sa.ForeignKey("organisations.id", ondelete="CASCADE"), nullable=False),
        sa.Column("shipment_id", sa.Integer(), sa.ForeignKey("shipments.id", ondelete="CASCADE"), nullable=False),
        sa.Column("container_id", sa.Integer(), sa.ForeignKey("containers.id", ondelete="CASCADE")),
        sa.Column("vin", sa.String(17), nullable=False),
        sa.Column("make", sa.String(100), nullable=False),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("color", sa.String(50)),
    )
    op.execute("""
        INSERT INTO vehicles (organisation_id, shipment_id, container_id, vin, make, model, year, color)
        SELECT s.organisation_id, s.id, c.id, s.vin, s.make, s.model, s.year, NULLIF(s.color, '')
        FROM shipments s LEFT JOIN containers c ON c.shipment_id = s.id ORDER BY s.id
    """)
    op.drop_constraint("uq_vehicle_org_vin", "shipments")
    for col in ("vin", "make", "model", "year", "color", "container_number"):
        op.drop_column("shipments", col)
    op.create_unique_constraint("uq_vehicle_org_vin", "vehicles", ["organisation_id", "vin"])
    for col in ("organisation_id", "shipment_id", "container_id", "vin"):
        op.create_index(f"ix_vehicles_{col}", "vehicles", [col])

    # 3. Everything that pointed at a vehicle now points at its shipment
    for table in ("documents", "financials", "audit_logs"):
        op.alter_column(table, "vehicle_id", new_column_name="shipment_id")
        op.execute(f"ALTER TABLE {table} RENAME CONSTRAINT {table}_vehicle_id_fkey TO {table}_shipment_id_fkey")
    op.execute("ALTER INDEX ix_documents_vehicle_id RENAME TO ix_documents_shipment_id")
    op.execute("ALTER TABLE financials RENAME CONSTRAINT financials_vehicle_id_key TO financials_shipment_id_key")

    # 4. Match the ports people typed to the new list
    shipments = sa.table("shipments", sa.column("port", sa.String), sa.column("terminal", sa.String))
    for old, (port, terminal) in OLD_PORTS.items():
        op.execute(shipments.update().where(sa.func.lower(sa.func.trim(shipments.c.port)) == old).values(
            port=port, terminal=sa.func.coalesce(sa.func.nullif(shipments.c.terminal, ""), sa.cast(terminal, sa.String))))
    op.execute("""UPDATE webhooks SET events = replace(events::text, '"vehicle.', '"shipment.')::json""")
    op.execute("""UPDATE plans SET features = replace(features::text, 'Unlimited vehicles', 'Unlimited shipments')::json""")


def downgrade() -> None:
    raise NotImplementedError("Restore a backup to go back: containers don't fit in the old structure")
