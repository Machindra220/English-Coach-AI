from fastapi import APIRouter, Depends

from app.ai_providers.registry import ProviderRegistry
from app.api.deps import current_user_id, get_box, get_db, get_registry
from app.core.crypto import SecretBox
from app.schemas.providers import ComparisonOut
from app.services.comparison_service import ComparisonService

router = APIRouter(tags=["providers"])


@router.get("/providers/compare", response_model=ComparisonOut)
async def compare_providers(
    user_id: int = Depends(current_user_id),
    db=Depends(get_db),
    registry: ProviderRegistry = Depends(get_registry),
    box: SecretBox = Depends(get_box),
) -> ComparisonOut:
    return await ComparisonService(db, registry, box).compare(user_id)
