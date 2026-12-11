from fastapi import APIRouter, Depends

from app.api.deps import current_user
from app.api.routes import analytics, auth, catalog, health, practice, presentation, providers_compare, sessions, settings, stats, vocabulary, writing

api_router = APIRouter(prefix="/api")

# Public: health check and the sign-in endpoints (each auth route protects itself where needed).
api_router.include_router(health.router)
api_router.include_router(auth.router)

# Everything else requires a valid login. The dependency here guards every route in these
# modules, including ones added later; routes also scope their queries with current_user_id.
for module in (catalog, settings, sessions, stats, practice, vocabulary, analytics, writing, providers_compare, presentation):
    api_router.include_router(module.router, dependencies=[Depends(current_user)])
