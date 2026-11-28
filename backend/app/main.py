from contextlib import asynccontextmanager
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import json
import os
from typing import Annotated, Generator
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import Request as URLRequest, urlopen
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, update
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from .database import create_database
from .models import Base, Hazard, RidePayment, RideRequest
from .schemas import (
    AnalyticsSummaryResponse,
    CandidateScoreResult,
    DataBackup,
    DataBackupRestoreResponse,
    FareEstimateRequest,
    FareEstimateResponse,
    HazardAnalyticsResponse,
    HazardBackup,
    HazardCreate,
    HazardListResponse,
    HazardRead,
    JourneyCompareRequest,
    JourneyCompareResponse,
    MonthlyActivityPoint,
    RideAvailabilityResponse,
    RideRequestCreate,
    RideRequestBackup,
    RideRequestListResponse,
    RideRequestRead,
    WaveCheckoutResponse,
    WavePaymentConfigResponse,
    WavePaymentStatusResponse,
    WaveRideCheckoutRequest,
)

PRIORITY_LABELS = {
    "safety": "Safety",
    "accessibility": "Accessibility",
    "affordability": "Affordability",
    "time": "Travel time",
}

SAFETY_GUIDANCE = {
    "service_status": "Informational guidance only. SafeMove 360 does not provide emergency dispatch.",
    "steps": [
        "If you are in immediate danger, contact local emergency services or seek help from a trusted nearby person.",
        "Share your location and travel plans with someone you trust when appropriate.",
        "Use well-lit, familiar routes where possible and remain alert to changing road conditions.",
        "Do not enter flooded roads or areas with hazards you cannot safely pass.",
        "Treat all SafeMove 360 community-submitted road reports as unverified until reviewed by an appropriate local authority.",
    ],
    "emergency_numbers": None,
}

WAVE_API_BASE_URL = "https://api.wave.com"


class WaveAPIError(Exception):
    pass


def _is_https_url(value: str) -> bool:
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    return (
        parsed.scheme == "https"
        and bool(parsed.hostname)
        and parsed.username is None
        and parsed.password is None
    )


def _is_wave_launch_url(value: str) -> bool:
    try:
        parsed = urlsplit(value)
    except ValueError:
        return False
    return (
        parsed.scheme == "https"
        and parsed.hostname == "pay.wave.com"
        and parsed.netloc == "pay.wave.com"
    )


def _wave_settings() -> dict[str, str | bool]:
    api_key = os.environ.get("SAFEMOVE_WAVE_API_KEY", "").strip()
    success_url = os.environ.get("SAFEMOVE_WAVE_SUCCESS_URL", "").strip()
    error_url = os.environ.get("SAFEMOVE_WAVE_ERROR_URL", "").strip()
    mode = os.environ.get("SAFEMOVE_WAVE_MODE", "disabled").strip().lower()

    if mode != "live":
        message = "Wave checkout is disabled in local development. No payment can be charged."
    elif not api_key:
        message = "Wave checkout needs a server-side Wave API key."
    elif not _is_https_url(success_url) or not _is_https_url(error_url):
        message = "Wave checkout needs public HTTPS success and error URLs."
    else:
        message = "Wave checkout is ready. Payment status is confirmed directly with Wave."

    return {
        "enabled": mode == "live" and bool(api_key)
        and _is_https_url(success_url) and _is_https_url(error_url),
        "api_key": api_key,
        "success_url": success_url,
        "error_url": error_url,
        "message": message,
    }


def _wave_api_request(
    path: str,
    api_key: str,
    payload: dict | None = None,
) -> dict:
    body = (
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
        if payload is not None
        else None
    )
    request = URLRequest(
        f"{WAVE_API_BASE_URL}{path}",
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Accept": "application/json",
            **({"Content-Type": "application/json"} if body is not None else {}),
        },
        method="POST" if body is not None else "GET",
    )
    try:
        with urlopen(request, timeout=10) as response:
            response_body = response.read()
    except HTTPError as error:
        raise WaveAPIError(
            f"Wave returned an HTTP {error.code} response."
        ) from error
    except (URLError, TimeoutError) as error:
        raise WaveAPIError("Could not reach Wave. Try again shortly.") from error

    try:
        result = json.loads(response_body)
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise WaveAPIError("Wave returned an unreadable response.") from error
    if not isinstance(result, dict):
        raise WaveAPIError("Wave returned an unexpected response.")
    return result


def _fare_totals(payload: FareEstimateRequest) -> tuple[Decimal, Decimal]:
    total = payload.base_fare_gmd + payload.distance_km * payload.rate_per_km_gmd
    per_passenger = total / payload.passenger_count
    return (
        total.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
        per_passenger.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP),
    )


def _checkout_response_matches(
    result: dict,
    payment: RidePayment,
) -> bool:
    try:
        amount_matches = Decimal(str(result.get("amount"))) == Decimal(
            payment.amount_gmd
        )
    except (InvalidOperation, TypeError):
        return False
    return (
        result.get("id") == payment.wave_checkout_id
        and result.get("client_reference") == payment.client_reference
        and result.get("currency") == payment.currency
        and amount_matches
    )


def _payment_status_response(
    payment: RidePayment,
    message: str,
) -> WavePaymentStatusResponse:
    return WavePaymentStatusResponse(
        payment_id=payment.id,
        status=payment.status,
        amount=payment.amount_gmd,
        currency="GMD",
        transaction_id=payment.transaction_id,
        ride_request_id=payment.ride_request_id,
        message=message,
    )


def _session_for(request: Request) -> Generator[Session, None, None]:
    with request.app.state.session_factory() as session:
        yield session


def _serialize_hazard(hazard: Hazard) -> HazardRead:
    return HazardRead.model_validate(hazard)


def _serialize_ride_request(ride_request: RideRequest) -> RideRequestRead:
    return RideRequestRead.model_validate(ride_request)


def _backup_datetime(value: datetime) -> datetime:
    return value.replace(tzinfo=None) if value.tzinfo else value


def _hazard_fingerprint(hazard: HazardBackup | Hazard) -> tuple:
    return (
        hazard.hazard_type,
        hazard.description,
        hazard.severity,
        hazard.affected_road_users,
        hazard.location_name,
        hazard.latitude,
        hazard.longitude,
        _backup_datetime(hazard.created_at),
    )


def _ride_request_fingerprint(
    ride_request: RideRequestBackup | RideRequest,
) -> tuple:
    return (
        ride_request.origin,
        ride_request.destination,
        _backup_datetime(ride_request.departure_time)
        if ride_request.departure_time
        else None,
        ride_request.passenger_count,
        ride_request.accessibility_needs,
        _backup_datetime(ride_request.created_at),
    )


def _score_candidate(
    candidate, priorities: dict[str, int]
) -> CandidateScoreResult:
    entered_scores = candidate.scores.model_dump()
    known = [
        factor
        for factor, score in entered_scores.items()
        if score is not None and priorities[factor] > 0
    ]
    unknown = [
        factor
        for factor, score in entered_scores.items()
        if score is None and priorities[factor] > 0
    ]
    total_priority = sum(priorities.values())
    covered_priority = sum(priorities[factor] for factor in known)
    if covered_priority == 0:
        score = Decimal("0")
    else:
        weighted_score = sum(
            entered_scores[factor] * priorities[factor] for factor in known
        )
        score = Decimal(weighted_score) / covered_priority
    coverage = Decimal(covered_priority * 100) / total_priority
    return CandidateScoreResult(
        name=candidate.name.strip(),
        score=float(score.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)),
        coverage_percent=float(
            coverage.quantize(Decimal("0.1"), rounding=ROUND_HALF_UP)
        ),
        factors_included=[PRIORITY_LABELS[factor] for factor in known],
        unknown_factors=[PRIORITY_LABELS[factor] for factor in unknown],
    )


def create_app(database_url: str | None = None) -> FastAPI:
    engine, session_factory = create_database(database_url)
    Base.metadata.create_all(bind=engine)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        yield
        engine.dispose()

    application = FastAPI(
        title="SafeMove 360 API",
        description=(
            "Local-first mobility service. Submitted hazards and ride requests "
            "are persisted in SQLite and remain unverified until locally reviewed."
        ),
        version="1.0.0",
        lifespan=lifespan,
        docs_url="/api/docs",
        redoc_url=None,
    )
    application.state.session_factory = session_factory
    database_dependency = Depends(_session_for)

    @application.get("/api/health")
    def health_check():
        return {"status": "ok", "storage": "sqlite"}

    @application.get(
        "/api/payments/config",
        response_model=WavePaymentConfigResponse,
    )
    def wave_payment_config():
        settings = _wave_settings()
        return WavePaymentConfigResponse(
            enabled=bool(settings["enabled"]),
            message=str(settings["message"]),
        )

    @application.get("/api/backup", response_model=DataBackup)
    def export_backup(session: Session = database_dependency):
        return DataBackup(
            version=1,
            exported_at=datetime.now(timezone.utc),
            hazards=[
                HazardBackup.model_validate(item)
                for item in session.scalars(select(Hazard).order_by(Hazard.id)).all()
            ],
            ride_requests=[
                RideRequestBackup.model_validate(item)
                for item in session.scalars(
                    select(RideRequest).order_by(RideRequest.id)
                ).all()
            ],
        )

    @application.post(
        "/api/backup/restore", response_model=DataBackupRestoreResponse
    )
    def restore_backup(
        backup: DataBackup,
        session: Session = database_dependency,
    ):
        if _wave_settings()["enabled"] and backup.ride_requests:
            raise HTTPException(
                status_code=409,
                detail="Ride interests can only be recorded after Wave confirms payment.",
            )
        existing_hazards = session.scalars(select(Hazard)).all()
        existing_requests = session.scalars(select(RideRequest)).all()
        hazard_fingerprints = {_hazard_fingerprint(item) for item in existing_hazards}
        request_fingerprints = {
            _ride_request_fingerprint(item) for item in existing_requests
        }
        imported_hazards = 0
        imported_requests = 0
        skipped_duplicates = 0

        try:
            for item in backup.hazards:
                fingerprint = _hazard_fingerprint(item)
                if fingerprint in hazard_fingerprints:
                    skipped_duplicates += 1
                    continue
                values = item.model_dump(exclude={"id", "created_at"})
                values.update(
                    created_at=item.created_at,
                    verification_status="unverified",
                )
                session.add(Hazard(**values))
                hazard_fingerprints.add(fingerprint)
                imported_hazards += 1

            for item in backup.ride_requests:
                fingerprint = _ride_request_fingerprint(item)
                if fingerprint in request_fingerprints:
                    skipped_duplicates += 1
                    continue
                values = item.model_dump(exclude={"id", "created_at", "status"})
                values.update(
                    created_at=item.created_at,
                    status="recorded",
                )
                session.add(RideRequest(**values))
                request_fingerprints.add(fingerprint)
                imported_requests += 1

            session.commit()
        except SQLAlchemyError as error:
            session.rollback()
            raise HTTPException(
                status_code=500, detail="Unable to restore the local backup."
            ) from error

        return DataBackupRestoreResponse(
            imported_hazards=imported_hazards,
            imported_ride_requests=imported_requests,
            skipped_duplicates=skipped_duplicates,
            message="Backup data was merged. Existing records were kept.",
        )

    @application.get("/api/hazards", response_model=HazardListResponse)
    def list_hazards(
        limit: Annotated[int, Query(ge=1, le=500)] = 100,
        offset: Annotated[int, Query(ge=0)] = 0,
        session: Session = database_dependency,
    ):
        total = session.scalar(select(func.count()).select_from(Hazard)) or 0
        items = session.scalars(
            select(Hazard)
            .order_by(Hazard.created_at.desc(), Hazard.id.desc())
            .offset(offset)
            .limit(limit)
        ).all()
        return HazardListResponse(
            items=[_serialize_hazard(item) for item in items],
            total=total,
            limit=limit,
            offset=offset,
        )

    @application.post(
        "/api/hazards",
        response_model=HazardRead,
        status_code=status.HTTP_201_CREATED,
    )
    def create_hazard(
        payload: HazardCreate,
        session: Session = database_dependency,
    ):
        hazard = Hazard(**payload.model_dump(), verification_status="unverified")
        session.add(hazard)
        try:
            session.commit()
        except SQLAlchemyError as error:
            session.rollback()
            raise HTTPException(
                status_code=500, detail="Unable to save the hazard report."
            ) from error
        session.refresh(hazard)
        return _serialize_hazard(hazard)

    @application.get("/api/hazards/map", response_model=HazardListResponse)
    def list_map_hazards(
        limit: Annotated[int, Query(ge=1, le=1000)] = 500,
        session: Session = database_dependency,
    ):
        total = session.scalar(select(func.count()).select_from(Hazard)) or 0
        items = session.scalars(
            select(Hazard).order_by(Hazard.created_at.desc(), Hazard.id.desc()).limit(limit)
        ).all()
        return HazardListResponse(
            items=[_serialize_hazard(item) for item in items],
            total=total,
            limit=limit,
            offset=0,
        )

    @application.delete("/api/hazards/{hazard_id}", status_code=status.HTTP_204_NO_CONTENT)
    def delete_hazard(hazard_id: int, session: Session = database_dependency):
        hazard = session.get(Hazard, hazard_id)
        if hazard is None:
            raise HTTPException(status_code=404, detail="Hazard report not found.")
        session.delete(hazard)
        session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @application.post("/api/routes/compare", response_model=JourneyCompareResponse)
    def compare_journeys(payload: JourneyCompareRequest):
        priorities = payload.priorities.model_dump()
        results = [
            _score_candidate(candidate, priorities) for candidate in payload.candidates
        ]
        results.sort(key=lambda result: result.score, reverse=True)
        return JourneyCompareResponse(
            results=results,
            priorities=payload.priorities,
            explanation=(
                "Scores use only the factors you entered and your selected priorities. "
                "Unknown factors are excluded from a score and reduce its coverage. "
                "This compares your own options; it does not calculate routes or verify conditions."
            ),
        )

    @application.get("/api/rides", response_model=RideAvailabilityResponse)
    def ride_availability():
        return RideAvailabilityResponse(
            provider_connected=False,
            rides=[],
            message=(
                "No transport operators are connected. Requests can be recorded locally "
                "for demonstration; no ride will be dispatched or matched."
            ),
        )

    @application.post(
        "/api/rides/request",
        response_model=RideRequestRead,
        status_code=status.HTTP_201_CREATED,
    )
    def create_ride_request(
        payload: RideRequestCreate,
        session: Session = database_dependency,
    ):
        if _wave_settings()["enabled"]:
            raise HTTPException(
                status_code=409,
                detail="Complete Wave checkout to record a ride interest.",
            )
        ride_request = RideRequest(**payload.model_dump(), status="recorded")
        session.add(ride_request)
        try:
            session.commit()
        except SQLAlchemyError as error:
            session.rollback()
            raise HTTPException(
                status_code=500, detail="Unable to save the ride request."
            ) from error
        session.refresh(ride_request)
        return _serialize_ride_request(ride_request)

    @application.get("/api/rides/requests", response_model=RideRequestListResponse)
    def list_ride_requests(
        limit: Annotated[int, Query(ge=1, le=500)] = 100,
        offset: Annotated[int, Query(ge=0)] = 0,
        session: Session = database_dependency,
    ):
        total = session.scalar(select(func.count()).select_from(RideRequest)) or 0
        items = session.scalars(
            select(RideRequest)
            .order_by(RideRequest.created_at.desc(), RideRequest.id.desc())
            .offset(offset)
            .limit(limit)
        ).all()
        return RideRequestListResponse(
            items=[_serialize_ride_request(item) for item in items],
            total=total,
            limit=limit,
            offset=offset,
        )

    @application.delete(
        "/api/rides/requests/{request_id}", status_code=status.HTTP_204_NO_CONTENT
    )
    def delete_ride_request(
        request_id: int,
        session: Session = database_dependency,
    ):
        ride_request = session.get(RideRequest, request_id)
        if ride_request is None:
            raise HTTPException(status_code=404, detail="Ride request not found.")
        session.delete(ride_request)
        session.commit()
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    @application.post(
        "/api/payments/wave/checkout",
        response_model=WaveCheckoutResponse,
        status_code=status.HTTP_201_CREATED,
    )
    def create_wave_checkout(
        payload: WaveRideCheckoutRequest,
        session: Session = database_dependency,
    ):
        settings = _wave_settings()
        if not settings["enabled"]:
            raise HTTPException(status_code=503, detail=str(settings["message"]))

        total, _ = _fare_totals(payload.fare)
        payment_id = str(uuid4())
        payment = RidePayment(
            id=payment_id,
            client_reference=payment_id,
            amount_gmd=f"{total:.2f}",
            currency="GMD",
            status="pending",
            ride_request_data=payload.ride_request.model_dump(mode="json"),
        )
        session.add(payment)
        try:
            session.commit()
        except SQLAlchemyError as error:
            session.rollback()
            raise HTTPException(
                status_code=500, detail="Unable to prepare the Wave checkout."
            ) from error

        try:
            result = _wave_api_request(
                "/v1/checkout/sessions",
                str(settings["api_key"]),
                {
                    "amount": payment.amount_gmd,
                    "currency": payment.currency,
                    "client_reference": payment.client_reference,
                    "success_url": settings["success_url"],
                    "error_url": settings["error_url"],
                },
            )
        except WaveAPIError as error:
            payment.status = "failed"
            session.commit()
            raise HTTPException(status_code=502, detail=str(error)) from error

        launch_url = result.get("wave_launch_url")
        if (
            not isinstance(result.get("id"), str)
            or not result["id"]
            or not isinstance(launch_url, str)
            or not _is_wave_launch_url(launch_url)
        ):
            payment.status = "failed"
            session.commit()
            raise HTTPException(
                status_code=502,
                detail="Wave returned an invalid checkout session.",
            )

        payment.wave_checkout_id = result["id"]
        if not _checkout_response_matches(result, payment):
            payment.status = "failed"
            session.commit()
            raise HTTPException(
                status_code=502,
                detail="Wave returned checkout details that did not match the request.",
            )

        try:
            session.commit()
        except SQLAlchemyError as error:
            session.rollback()
            raise HTTPException(
                status_code=500,
                detail="Wave created a checkout, but SafeMove could not save its reference.",
            ) from error

        return WaveCheckoutResponse(
            payment_id=payment.id,
            status="pending",
            amount=payment.amount_gmd,
            currency="GMD",
            wave_launch_url=launch_url,
            message="Complete payment in Wave, then return to SafeMove to check its status.",
        )

    @application.get(
        "/api/payments/{payment_id}",
        response_model=WavePaymentStatusResponse,
    )
    def get_wave_payment_status(
        payment_id: str,
        session: Session = database_dependency,
    ):
        payment = session.get(RidePayment, payment_id)
        if payment is None:
            raise HTTPException(status_code=404, detail="Wave payment not found.")
        if payment.status != "pending":
            message = (
                "Wave confirmed payment and the ride interest was recorded."
                if payment.status == "paid"
                else f"This Wave checkout is {payment.status}."
            )
            return _payment_status_response(payment, message)

        settings = _wave_settings()
        if not settings["enabled"]:
            raise HTTPException(
                status_code=503,
                detail="Wave verification is unavailable until live checkout is configured.",
            )
        if not payment.wave_checkout_id:
            raise HTTPException(
                status_code=409,
                detail="This payment has no Wave checkout reference.",
            )

        try:
            result = _wave_api_request(
                f"/v1/checkout/sessions/{quote(payment.wave_checkout_id, safe='')}",
                str(settings["api_key"]),
            )
        except WaveAPIError as error:
            raise HTTPException(status_code=502, detail=str(error)) from error

        if not _checkout_response_matches(result, payment):
            raise HTTPException(
                status_code=502,
                detail="Wave returned checkout details that did not match this payment.",
            )

        checkout_status = result.get("checkout_status")
        payment_status = result.get("payment_status")
        if checkout_status == "expired":
            payment.status = "expired"
            session.commit()
            return _payment_status_response(payment, "The Wave checkout expired.")
        if payment_status in {"cancelled", "failed"}:
            payment.status = "failed"
            session.commit()
            return _payment_status_response(
                payment,
                "Wave reports that payment was cancelled or failed.",
            )
        if checkout_status != "complete" or payment_status != "succeeded":
            return _payment_status_response(
                payment,
                "Payment is not confirmed yet. Complete checkout in Wave and check again.",
            )
        transaction_id = result.get("transaction_id")
        if not isinstance(transaction_id, str) or not transaction_id:
            raise HTTPException(
                status_code=502,
                detail="Wave confirmed checkout without a transaction reference.",
            )

        claimed = session.execute(
            update(RidePayment)
            .where(RidePayment.id == payment.id, RidePayment.status == "pending")
            .values(status="processing"),
            execution_options={"synchronize_session": False},
        )
        if claimed.rowcount != 1:
            session.rollback()
            payment = session.get(RidePayment, payment_id)
            if payment is None:
                raise HTTPException(status_code=404, detail="Wave payment not found.")
            return _payment_status_response(
                payment,
                "Wave payment status was already processed.",
            )

        try:
            ride_payload = RideRequestCreate.model_validate(payment.ride_request_data)
            ride_request = RideRequest(
                **ride_payload.model_dump(),
                status="recorded",
            )
            session.add(ride_request)
            session.flush()
            payment.status = "paid"
            payment.transaction_id = transaction_id
            payment.ride_request_id = ride_request.id
            session.commit()
        except (SQLAlchemyError, ValueError) as error:
            session.rollback()
            raise HTTPException(
                status_code=500,
                detail="Wave confirmed payment, but SafeMove could not record the ride interest.",
            ) from error

        return _payment_status_response(
            payment,
            "Wave confirmed payment and the ride interest was recorded.",
        )

    @application.post("/api/fares/estimate", response_model=FareEstimateResponse)
    def estimate_fare(payload: FareEstimateRequest):
        total, per_passenger = _fare_totals(payload)
        return FareEstimateResponse(
            total_estimate_gmd=total,
            per_passenger_estimate_gmd=per_passenger,
            formula=(
                f"({payload.distance_km} km × D {payload.rate_per_km_gmd}/km + "
                f"D {payload.base_fare_gmd} base fare) ÷ {payload.passenger_count} passenger(s)"
            ),
            caveat=(
                "Calculated from values you entered. This is not a verified operator fare "
                "or a quote; confirm the actual fare with your transport provider."
            ),
        )

    @application.get("/api/safety/guidance")
    def get_safety_guidance():
        return SAFETY_GUIDANCE

    @application.get("/api/analytics/summary", response_model=AnalyticsSummaryResponse)
    def analytics_summary(session: Session = database_dependency):
        total = session.scalar(select(func.count()).select_from(Hazard)) or 0
        unverified = (
            session.scalar(
                select(func.count()).select_from(Hazard).where(
                    Hazard.verification_status == "unverified"
                )
            )
            or 0
        )
        type_rows = session.execute(
            select(Hazard.hazard_type, func.count()).group_by(Hazard.hazard_type)
        ).all()
        severity_rows = session.execute(
            select(Hazard.severity, func.count()).group_by(Hazard.severity)
        ).all()
        ride_count = session.scalar(select(func.count()).select_from(RideRequest)) or 0
        current_month = datetime.now(timezone.utc).strftime("%Y-%m")
        current_year, current_month_number = map(int, current_month.split("-"))
        first_month_number = current_year * 12 + current_month_number - 1 - 11
        first_year, first_month_index = divmod(first_month_number, 12)
        first_month = f"{first_year:04d}-{first_month_index + 1:02d}"
        hazard_months = dict(
            session.execute(
                select(func.strftime("%Y-%m", Hazard.created_at), func.count())
                .where(
                    func.strftime("%Y-%m", Hazard.created_at) >= first_month,
                    func.strftime("%Y-%m", Hazard.created_at) <= current_month,
                )
                .group_by(func.strftime("%Y-%m", Hazard.created_at))
            ).all()
        )
        request_months = dict(
            session.execute(
                select(func.strftime("%Y-%m", RideRequest.created_at), func.count())
                .where(
                    func.strftime("%Y-%m", RideRequest.created_at) >= first_month,
                    func.strftime("%Y-%m", RideRequest.created_at) <= current_month,
                )
                .group_by(func.strftime("%Y-%m", RideRequest.created_at))
            ).all()
        )
        monthly_activity = []
        for offset in range(12):
            month_number = first_month_number + offset
            year, month_index = divmod(month_number, 12)
            month = f"{year:04d}-{month_index + 1:02d}"
            monthly_activity.append(
                MonthlyActivityPoint(
                    month=month,
                    hazards=hazard_months.get(month, 0),
                    ride_requests=request_months.get(month, 0),
                )
            )
        hazard_analytics = HazardAnalyticsResponse(
            total=total,
            unverified=unverified,
            by_type=dict(type_rows),
            by_severity=dict(severity_rows),
        )
        return AnalyticsSummaryResponse(
            hazards=hazard_analytics,
            ride_requests_recorded=ride_count,
            monthly_activity=monthly_activity,
            transport_providers_connected=False,
            data_notice=(
                "Counts come from this local database. Hazard descriptions, severity, "
                "and affected locations are community-submitted and unverified."
            ),
        )

    @application.get("/api/safety")
    def safety_page_alias():
        return SAFETY_GUIDANCE

    @application.exception_handler(SQLAlchemyError)
    async def database_error_handler(_request: Request, _error: SQLAlchemyError):
        return JSONResponse(
            status_code=500,
            content={"detail": "The local database could not complete this request."},
        )

    return application


app = create_app()
