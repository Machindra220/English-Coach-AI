from fastapi import APIRouter

from app.api.routes import analytics, catalog, health, practice, presentation, providers_compare, sessions, settings, stats, vocabulary, writing

api_router = APIRouter(prefix="/api")
for module in (health, catalog, settings, sessions, stats, practice, vocabulary, analytics, writing, providers_compare, presentation):
    api_router.include_router(module.router)
