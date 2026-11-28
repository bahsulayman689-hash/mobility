from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import JSON, DateTime, Float, Integer, String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Base(DeclarativeBase):
    pass


class Hazard(Base):
    __tablename__ = "hazards"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    hazard_type: Mapped[str] = mapped_column(String(60), index=True)
    description: Mapped[str] = mapped_column(Text)
    severity: Mapped[int] = mapped_column(Integer)
    affected_road_users: Mapped[str] = mapped_column(String(40))
    location_name: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    verification_status: Mapped[str] = mapped_column(String(24), default="unverified")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)

class RideRequest(Base):
    __tablename__ = "ride_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    origin: Mapped[str] = mapped_column(String(120))
    destination: Mapped[str] = mapped_column(String(120))
    departure_time: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    passenger_count: Mapped[int] = mapped_column(Integer)
    accessibility_needs: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(24), default="recorded")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)


class RidePayment(Base):
    __tablename__ = "ride_payments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    client_reference: Mapped[str] = mapped_column(String(255), unique=True)
    wave_checkout_id: Mapped[Optional[str]] = mapped_column(
        String(32), unique=True, nullable=True
    )
    amount_gmd: Mapped[str] = mapped_column(String(24))
    currency: Mapped[str] = mapped_column(String(3), default="GMD")
    status: Mapped[str] = mapped_column(String(16), default="pending")
    ride_request_data: Mapped[dict] = mapped_column(JSON)
    transaction_id: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    ride_request_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
