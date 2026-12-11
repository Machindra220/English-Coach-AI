"""Sign up, sign in, sign out and "who am I"."""

import logging

from fastapi import APIRouter, Depends, Request, Response

from app.api.deps import auth_service, current_user
from app.core.config import Settings
from app.core.security import clear_session_cookie, csrf_token_for, read_session_token, set_session_cookie
from app.models import User
from app.schemas.auth import AuthConfigOut, LoginIn, PasswordChangeIn, ProfileIn, RegisterIn, SessionUserOut
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["auth"])
log = logging.getLogger("app.auth")


def _user_out(user: User, request: Request, token: str) -> SessionUserOut:
    return SessionUserOut(
        id=user.id, name=user.display_name, email=user.email or "", csrf_token=csrf_token_for(token, request.app.state.csrf_key)
    )


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.get("/config", response_model=AuthConfigOut)
async def config(request: Request, svc: AuthService = Depends(auth_service)):
    settings: Settings = request.app.state.settings
    return AuthConfigOut(registration_mode=settings.registration_mode, needs_setup=not await svc.any_login_user())


@router.post("/login", response_model=SessionUserOut)
async def login(data: LoginIn, request: Request, response: Response, svc: AuthService = Depends(auth_service)):
    settings: Settings = request.app.state.settings
    # Replace any session this browser already had (a fresh token on every login).
    await svc.logout(read_session_token(request, settings))
    result = await svc.login(
        email=data.email,
        password=data.password,
        remember=data.remember,
        ip=_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    set_session_cookie(response, request, settings, result.token, result.session)
    return _user_out(result.user, request, result.token)


@router.post("/register", response_model=SessionUserOut, status_code=201)
async def register(data: RegisterIn, request: Request, response: Response, svc: AuthService = Depends(auth_service)):
    settings: Settings = request.app.state.settings
    request.app.state.register_limiter.check(f"register:{_client_ip(request)}")
    user = await svc.register(name=data.name, email=data.email, password=data.password, invite_code=data.invite_code)
    await svc.logout(read_session_token(request, settings))
    token, session = await svc.start_session_for(user, remember=data.remember, user_agent=request.headers.get("user-agent"))
    set_session_cookie(response, request, settings, token, session)
    return _user_out(user, request, token)


@router.post("/logout", status_code=204)
async def logout(request: Request, svc: AuthService = Depends(auth_service)) -> Response:
    settings: Settings = request.app.state.settings
    await svc.logout(read_session_token(request, settings))
    response = Response(status_code=204)
    clear_session_cookie(response, request, settings)
    # Ask the browser to drop anything it cached for this site.
    response.headers["Clear-Site-Data"] = '"cache"'
    return response


@router.get("/me", response_model=SessionUserOut)
async def me(request: Request, user: User = Depends(current_user)):
    """Who is signed in, plus the CSRF token for this session."""
    return _user_out(user, request, read_session_token(request, request.app.state.settings) or "")


@router.patch("/me", response_model=SessionUserOut)
async def update_me(data: ProfileIn, request: Request, user: User = Depends(current_user), svc: AuthService = Depends(auth_service)):
    """Change your display name."""
    user = await svc.update_profile(await svc.db.merge(user), name=data.name)
    return _user_out(user, request, read_session_token(request, request.app.state.settings) or "")


@router.post("/password", response_model=SessionUserOut)
async def change_password(
    data: PasswordChangeIn,
    request: Request,
    response: Response,
    user: User = Depends(current_user),
    svc: AuthService = Depends(auth_service),
):
    """Change your password. Every other device is signed out; this browser gets a fresh session."""
    settings: Settings = request.app.state.settings
    request.app.state.password_limiter.check(f"password:{user.id}")
    user = await svc.db.merge(user)
    token, session = await svc.change_password(
        user,
        current_password=data.current_password,
        new_password=data.new_password,
        session_id=getattr(request.state, "auth_session_id", None),
        user_agent=request.headers.get("user-agent"),
    )
    set_session_cookie(response, request, settings, token, session)
    return _user_out(user, request, token)
