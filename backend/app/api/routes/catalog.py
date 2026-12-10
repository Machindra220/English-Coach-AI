from fastapi import APIRouter, Depends

from app.ai_providers.registry import ProviderRegistry
from app.api.deps import get_registry
from app.prompts.catalog import DURATIONS_MIN, LEVELS, VOICE_TOPICS
from app.schemas.catalog import CatalogOut, LevelOut, ModelOptionOut, ProviderCatalogOut, TopicOut
from app.services.pricing import price_table_for_display

router = APIRouter(tags=["catalog"])


@router.get("/catalog", response_model=CatalogOut)
async def catalog(registry: ProviderRegistry = Depends(get_registry)) -> CatalogOut:
    providers = [
        ProviderCatalogOut(
            id=i.id,
            name=i.name,
            realtime_voice=i.capabilities.realtime_voice,
            pronunciation_assessment=i.capabilities.pronunciation_assessment,
            realtime_models=[ModelOptionOut.model_validate(m) for m in i.realtime_models],
            transcription_models=[ModelOptionOut.model_validate(m) for m in i.transcription_models],
            voices=[ModelOptionOut.model_validate(v) for v in i.voices],
            default_realtime_model=i.default_realtime_model,
            default_transcription_model=i.default_transcription_model,
            default_voice=i.default_voice,
            key_help_url=i.key_help_url,
            analysis_models=[ModelOptionOut.model_validate(m) for m in i.analysis_models],
            default_analysis_model=i.default_analysis_model,
        )
        for i in registry.all_info()
    ]
    return CatalogOut(
        topics=[TopicOut.model_validate(t) for t in VOICE_TOPICS],
        levels=[LevelOut.model_validate(lv) for lv in LEVELS],
        durations_min=DURATIONS_MIN,
        providers=providers,
        pricing=price_table_for_display(),
    )
