from app.schemas.common import ApiModel, UtcDatetime


class ProviderUsageOut(ApiModel):
    sessions: int
    speaking_minutes: float
    estimated_cost_usd: float
    average_overall_score: float | None
    reports: int
    writing_submissions: int
    last_used_at: UtcDatetime | None


class ProviderComparisonOut(ApiModel):
    id: str
    name: str
    key_status: str
    is_preferred: bool
    realtime_transport: str
    default_realtime_model: str
    default_analysis_model: str
    voices: int
    built_in_transcription: bool
    pronunciation_assessment: bool
    audio_in_per_million: float | None
    audio_out_per_million: float | None
    notes: list[str]
    usage: ProviderUsageOut


class ComparisonOut(ApiModel):
    providers: list[ProviderComparisonOut]
    price_note: str
