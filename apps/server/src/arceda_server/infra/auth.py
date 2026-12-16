"""AuthProvider abstraction (none for local dev, single_user default for production)."""

from __future__ import annotations

import hashlib
import hmac
from typing import Protocol

from ..domain.errors import UnauthorizedError
from ..domain.ports import RequestContext
from .config import Settings


class AuthProvider(Protocol):
    def authenticate_headers(
        self, authorization: str | None, session_cookie: str | None
    ) -> RequestContext: ...


class NoneAuthProvider:
    """Local development only (127.0.0.1)."""

    def __init__(self, owner_id: str) -> None:
        self._owner_id = owner_id

    def authenticate_headers(
        self, authorization: str | None, session_cookie: str | None
    ) -> RequestContext:
        _ = (authorization, session_cookie)
        return RequestContext(
            actor_id=self._owner_id,
            owner_id=self._owner_id,
            source="web",
            scopes=frozenset({"read", "write"}),
        )


class SingleUserAuthProvider:
    """Production single-user session cookie / Bearer token authentication."""

    def __init__(self, owner_id: str, session_secret: str) -> None:
        self._owner_id = owner_id
        self._secret = session_secret.encode("utf-8")

    def issue_session_token(self) -> str:
        sig = hmac.new(self._secret, self._owner_id.encode("utf-8"), hashlib.sha256).hexdigest()
        return f"{self._owner_id}.{sig}"

    def authenticate_headers(
        self, authorization: str | None, session_cookie: str | None
    ) -> RequestContext:
        expected = self.issue_session_token()
        if session_cookie and hmac.compare_digest(session_cookie, expected):
            return RequestContext(
                actor_id=self._owner_id,
                owner_id=self._owner_id,
                source="web",
                scopes=frozenset({"read", "write"}),
            )
        if authorization and authorization.startswith("Bearer "):
            token = authorization.removeprefix("Bearer ").strip()
            if hmac.compare_digest(token, expected):
                return RequestContext(
                    actor_id=self._owner_id,
                    owner_id=self._owner_id,
                    source="api",
                    scopes=frozenset({"read", "write"}),
                )
        raise UnauthorizedError("Authentication required.")


def build_auth_provider(settings: Settings) -> AuthProvider:
    if settings.auth_mode == "single_user":
        return SingleUserAuthProvider(
            owner_id=settings.single_user_owner_id,
            session_secret=settings.session_secret,
        )
    return NoneAuthProvider(owner_id=settings.single_user_owner_id)
