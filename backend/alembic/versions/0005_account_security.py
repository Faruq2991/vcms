"""email verification, password reset, two-factor login, revocable sessions

Revision ID: 0005
Revises: 0004
"""
import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

COLUMNS = [
    sa.Column("email_verified_at", sa.DateTime(timezone=True)),
    sa.Column("token_version", sa.Integer(), nullable=False, server_default="0"),
    sa.Column("totp_secret", sa.String(255)),
    sa.Column("totp_enabled_at", sa.DateTime(timezone=True)),
    sa.Column("totp_last_step", sa.BigInteger()),
    sa.Column("totp_failures", sa.Integer(), nullable=False, server_default="0"),
    sa.Column("totp_locked_until", sa.DateTime(timezone=True)),
    sa.Column("recovery_codes", sa.JSON()),
]


def upgrade() -> None:
    for column in COLUMNS:
        op.add_column("users", column)
    op.add_column("invites", sa.Column("sent_by_email", sa.Boolean(), nullable=False, server_default="false"))
    op.create_table(
        "email_tokens",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("purpose", sa.String(20), nullable=False),
        sa.Column("token_hash", sa.String(64), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_email_tokens_user_id", "email_tokens", ["user_id"])


def downgrade() -> None:
    op.drop_column("invites", "sent_by_email")
    op.drop_table("email_tokens")
    for column in COLUMNS:
        op.drop_column("users", column.name)
