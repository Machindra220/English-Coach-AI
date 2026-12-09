from app.schemas.common import ApiModel


class TopicOut(ApiModel):
    key: str
    title: str
    description: str


class LevelOut(ApiModel):
    key: str
    title: str
    description: str


class ModelOptionOut(ApiModel):
    id: str
    label: str
    description: str = ""


class ProviderCatalogOut(ApiModel):
    id: str
    name: str
    realtime_voice: bool
    pronunciation_assessment: bool
    realtime_models: list[ModelOptionOut]
    transcription_models: list[ModelOptionOut]
    voices: list[ModelOptionOut]
    default_realtime_model: str
    default_transcription_model: str
    default_voice: str
    key_help_url: str
    analysis_models: list[ModelOptionOut]
    default_analysis_model: str


class CatalogOut(ApiModel):
    topics: list[TopicOut]
    levels: list[LevelOut]
    durations_min: list[int]
    providers: list[ProviderCatalogOut]
    pricing: dict
