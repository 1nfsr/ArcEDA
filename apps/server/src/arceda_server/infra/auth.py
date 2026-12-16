"""AuthProvider abstraction (none for local dev, single_user default for production)."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from typing import Protocol

from ..domain.errors import UnauthorizedError
from ..domain.ports import RequestContext
from .auth_repository import SqlAlchemyApiTokenRepository
from .config import Settings

PBKDF2_ITERATIONS = 200_000


def hash_password(password: str, salt: str | None = None) -> str:
    """Hash a password using PBKDF2-HMAC-SHA256 (`pbkdf2_sha256$<salt>$<hex>`)."""
    used_salt = salt or secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), used_salt.encode("utf-8"), PBKDF2_ITERATIONS
    )
    return f"pbkdf2_sha256${used_salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Constant-time verification supporting `pbkdf2_sha256$<salt>$<hex>` and `sha256:<hex>`."""
    if not stored_hash:
        return False
    if stored_hash.startswith("pbkdf2_sha256$"):
        parts = stored_hash.split("$")
        if len(parts) != 3:
            return False
        _, salt, expected_hex = parts
        candidate = hash_password(password, salt=salt).split("$")[2]
        return hmac.compare_digest(candidate, expected_hex)
    if stored_hash.startswith("sha256:"):
        expected_hex = stored_hash.removeprefix("sha256:")
        candidate = hashlib.sha256(password.encode("utf-8")).hexdigest()
        return hmac.compare_digest(candidate, expected_hex)
    return False


class AuthProvider(Protocol):
    mode: str

    def authenticate_headers(
        self, authorization: str | None, session_cookie: str | None
    ) -> RequestContext: ...

    def verify_login(self, password: str) -> str: ...


class NoneAuthProvider:
    """Local development only (127.0.0.1)."""

    mode = "none"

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

    def verify_login(self, password: str) -> str:
        _ = password
        return "dev-no-auth"


class SingleUserAuthProvider:
    """Production single-user HttpOnly Session Cookie + hashed Bearer `api_tokens` auth."""

    mode = "single_user"

    def __init__(
        self,
        owner_id: str,
        password_hash: str,
        session_secret: str,
        token_repo: SqlAlchemyApiTokenRepository | None = None,
    ) -> None:
        self._owner_id = owner_id
        self._password_hash = password_hash
        self._secret = session_secret.encode("utf-8")
        self._tokens = token_repo

    def issue_session_token(self) -> str:
        sig = hmac.new(self._secret, self._owner_id.encode("utf-8"), hashlib.sha256).hexdigest()
        return f"{self._owner_id}.{sig}"

    def verify_login(self, password: str) -> str:
        if not verify_password(password, self._password_hash):
            raise UnauthorizedError("Invalid password.")
        return self.issue_session_token()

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
            if self._tokens is not None:
                rec = self._tokens.verify_plaintext(token)
                if rec is not None:
                    scopes = (
                        frozenset({"read", "write"})
                        if rec.scope == "write"
                        else frozenset({"read"})
                    )
                    return RequestContext(
                        actor_id=f"token:{rec.id}",
                        owner_id=rec.owner_id,
                        source="api",
                        scopes=scopes,
                    )
        raise UnauthorizedError("Authentication required.")


def build_auth_provider(
    settings: Settings, token_repo: SqlAlchemyApiTokenRepository | None = None
) -> AuthProvider:
    if settings.auth_mode == "single_user":
        return SingleUserAuthProvider(
            owner_id=settings.single_user_owner_id,
            password_hash=settings.single_user_password_hash,
            session_secret=settings.session_secret,
            token_repo=token_repo,
        )
    return NoneAuthProvider(owner_id=settings.single_user_owner_id)
