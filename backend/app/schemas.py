from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

HazardType = Literal[
    "Pothole or damaged surface",
    "Flooding",
    "Broken or blocked sidewalk",
    "Dangerous crossing",
    "Poor lighting",
    "Road obstruction",
    "Other road hazard",
]

RoadUser = Literal[
    "All road users",
    "Pedestrians",
    "Cyclists",
    "Wheelchair users",
    "Children",
    "Older adults",
    "Other",
]


class HazardCreate(BaseModel):
    hazard_type: HazardType
    description: str = Field(min_length=8, max_length=2000)
    severity: int = Field(ge=1, le=5)
    affected_road_users: RoadUser
    location_name: str | None = Field(default=None, max_length=120)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class HazardRead(HazardCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int
    verification_status: Literal["unverified"]
    created_at: datetime


class RideRequestCreate(BaseModel):
    origin: str = Field(min_length=2, max_length=120)
    destination: str = Field(min_length=2, max_length=120)
    departure_time: datetime | None = None
    passenger_count: int = Field(ge=1, le=12)
    accessibility_needs: str | None = Field(default=None, max_length=1000)


class RideRequestRead(RideRequestCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: Literal["recorded"]
    created_at: datetime


class HazardBackup(HazardCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int = Field(gt=0)
    created_at: datetime


class RideRequestBackup(RideRequestCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int = Field(gt=0)
    status: Literal["recorded"]
    created_at: datetime


class DataBackup(BaseModel):
    version: Literal[1]
    exported_at: datetime
    hazards: list[HazardBackup] = Field(max_length=10000)
    ride_requests: list[RideRequestBackup] = Field(max_length=10000)


class DataBackupRestoreResponse(BaseModel):
    imported_hazards: int
    imported_ride_requests: int
    skipped_duplicates: int
    message: str


class JourneyPriorities(BaseModel):
    safety: int = Field(default=3, ge=0, le=5)
    accessibility: int = Field(default=3, ge=0, le=5)
    affordability: int = Field(default=3, ge=0, le=5)
    time: int = Field(default=1, ge=0, le=5)

    @model_validator(mode="after")
    def at_least_one_priority(self):
        if not any(self.model_dump().values()):
            raise ValueError("Set a non-zero priority for at least one factor.")
        return self


class CandidateScores(BaseModel):
    safety: int | None = Field(default=None, ge=0, le=100)
    accessibility: int | None = Field(default=None, ge=0, le=100)
    affordability: int | None = Field(default=None, ge=0, le=100)
    time: int | None = Field(default=None, ge=0, le=100)


class JourneyCandidate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    scores: CandidateScores


class JourneyCompareRequest(BaseModel):
    priorities: JourneyPriorities
    candidates: list[JourneyCandidate] = Field(min_length=2, max_length=5)

    @model_validator(mode="after")
    def candidate_names_are_unique(self):
        names = [candidate.name.strip().casefold() for candidate in self.candidates]
        if len(set(names)) != len(names):
            raise ValueError("Each journey option needs a distinct name.")
        if any(
            not any(score is not None for score in candidate.scores.model_dump().values())
            for candidate in self.candidates
        ):
            raise ValueError("Each option needs at least one known factor score.")
        return self


class CandidateScoreResult(BaseModel):
    name: str
    score: float
    coverage_percent: float
    factors_included: list[str]
    unknown_factors: list[str]


class JourneyCompareResponse(BaseModel):
    results: list[CandidateScoreResult]
    priorities: JourneyPriorities
    explanation: str


class FareEstimateRequest(BaseModel):
    distance_km: Decimal = Field(gt=0, le=Decimal("1000"))
    rate_per_km_gmd: Decimal = Field(ge=0, le=Decimal("10000"))
    base_fare_gmd: Decimal = Field(default=Decimal("0"), ge=0, le=Decimal("10000"))
    passenger_count: int = Field(default=1, ge=1, le=12)


class FareEstimateResponse(BaseModel):
    currency: Literal["GMD"] = "GMD"
    total_estimate_gmd: Decimal
    per_passenger_estimate_gmd: Decimal
    formula: str
    caveat: str


class WavePaymentConfigResponse(BaseModel):
    enabled: bool
    provider: Literal["Wave"] = "Wave"
    currency: Literal["GMD"] = "GMD"
    message: str


class WaveRideCheckoutRequest(BaseModel):
    ride_request: RideRequestCreate
    fare: FareEstimateRequest

    @model_validator(mode="after")
    def passenger_counts_match(self):
        if self.ride_request.passenger_count != self.fare.passenger_count:
            raise ValueError(
                "The fare estimate passenger count must match the ride request."
            )
        return self


class WaveCheckoutResponse(BaseModel):
    payment_id: str
    status: Literal["pending"]
    amount: str
    currency: Literal["GMD"]
    wave_launch_url: str
    message: str


class WavePaymentStatusResponse(BaseModel):
    payment_id: str
    status: Literal["pending", "paid", "failed", "expired"]
    amount: str
    currency: Literal["GMD"]
    transaction_id: str | None = None
    ride_request_id: int | None = None
    message: str


class HazardListResponse(BaseModel):
    items: list[HazardRead]
    total: int
    limit: int
    offset: int


class RideRequestListResponse(BaseModel):
    items: list[RideRequestRead]
    total: int
    limit: int
    offset: int


class RideAvailabilityResponse(BaseModel):
    provider_connected: Literal[False] = False
    rides: list[dict] = Field(default_factory=list)
    message: str


class HazardAnalyticsResponse(BaseModel):
    total: int
    unverified: int
    by_type: dict[str, int]
    by_severity: dict[int, int]


class MonthlyActivityPoint(BaseModel):
    month: str
    hazards: int
    ride_requests: int


class AnalyticsSummaryResponse(BaseModel):
    hazards: HazardAnalyticsResponse
    ride_requests_recorded: int
    monthly_activity: list[MonthlyActivityPoint]
    transport_providers_connected: Literal[False] = False
    data_notice: str
