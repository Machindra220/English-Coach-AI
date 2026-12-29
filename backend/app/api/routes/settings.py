from fastapi import APIRouter, Depends, Request

from app.api.deps import current_user_id, provider_service, settings_service
from app.schemas.settings import ApiKeyIn, ProviderStatusOut, SettingsOut, SettingsUpdate
from app.services.provider_service import ProviderService
from app.services.settings_service import SettingsService

router = APIRouter(tags=["settings"])


@router.get("/settings", response_model=SettingsOut)
async def get_settings(user_id: int = Depends(current_user_id), svc: SettingsService = Depends(settings_service)):
    return await svc.get(user_id)


@router.put("/settings", response_model=SettingsOut)
async def update_settings(
    data: SettingsUpdate, user_id: int = Depends(current_user_id), svc: SettingsService = Depends(settings_service)
):
    return await svc.update(user_id, data)


@router.get("/providers", response_model=list[ProviderStatusOut])
async def list_providers(user_id: int = Depends(current_user_id), svc: ProviderService = Depends(provider_service)):
    return await svc.statuses(user_id)


@router.put("/providers/{provider}/key", response_model=ProviderStatusOut)
async def save_key(
    provider: str, data: ApiKeyIn, request: Request, user_id: int = Depends(current_user_id), svc: ProviderService = Depends(provider_service)
):
    request.app.state.writing_limiter.check(f"key:{user_id}")
    return await svc.save_key(user_id, provider, data.api_key)


@router.post("/providers/{provider}/test", response_model=ProviderStatusOut)
async def test_key(
    provider: str, request: Request, user_id: int = Depends(current_user_id), svc: ProviderService = Depends(provider_service)
):
    request.app.state.writing_limiter.check(f"key:{user_id}")
    return await svc.test_key(user_id, provider)


@router.delete("/providers/{provider}/key", response_model=ProviderStatusOut)
async def delete_key(provider: str, user_id: int = Depends(current_user_id), svc: ProviderService = Depends(provider_service)):
    return await svc.delete_key(user_id, provider)
