"""A browser that may skip the two-factor code for a while. Only a hash of its cookie is stored."""
from sqlalchemy import Column, DateTime, ForeignKey, Integer, String

from app.database import Base


class TrustedDevice(Base):
    __tablename__ = "trusted_devices"

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(64), nullable=False, unique=True)
    # The user's token_version when trust was given. Anything that signs the person
    # out everywhere raises that number, and so ends the trust as well.
    token_version = Column(Integer, nullable=False)
    label = Column(String(100), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False)
    last_used_at = Column(DateTime(timezone=True), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
