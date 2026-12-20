"""Optional Cognito login. OAuth credentials never enter the frontend."""

import base64
import hashlib
import os
import re
import secrets
import time
from dataclasses import dataclass
from html import escape
from pathlib import Path
from urllib.parse import urlencode

import httpx
import jwt
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import HTMLResponse, RedirectResponse

from server import store


CARE_ID = re.compile(r"[A-Za-z0-9_-]{1,128}")
GROUPS = {f"saathi-{role}": role for role in ("patient", "primary", "covering", "caretaker")}
SESSION = "__Host-saathi-session"
LOGIN = "__Host-saathi-login"
COOKIE_OPTIONS = dict(secure=True, httponly=True, samesite="lax")
PRIVATE_HEADERS = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
LOGIN_SECONDS = 600
SESSION_SECONDS = 3600
CALLBACK = "/api/auth/callback"


@dataclass(frozen=True)
class Principal:
    role: str
    care_id: str
    storage_key: str


def storage_key(pool_id: str, care_id: str) -> str:
    """All members of a care team share a journey, distinct from any demo cookie."""
    return "cognito:" + hashlib.sha256(f"{pool_id}\0{care_id}".encode()).hexdigest()


@dataclass(frozen=True)
class Cognito:
    pool_id: str
    client_id: str
    domain: str
    origin: str
    issuer: str

    @classmethod
    def from_env(cls) -> "Cognito | None":
        pool = os.getenv("SAATHI_COGNITO_POOL_ID")
        client = os.getenv("SAATHI_COGNITO_CLIENT_ID")
        domain = os.getenv("SAATHI_COGNITO_DOMAIN")
        origin = os.getenv("SAATHI_PUBLIC_ORIGIN")
        if all(setting is None for setting in (pool, client, domain, origin)):
            return None
        if not (pool and client and domain and origin):
            raise RuntimeError("Set all four Saathi Cognito settings or unset them for the local demo.")
        domain = domain.removesuffix("/")
        origin = origin.removesuffix("/")
        region = pool.partition("_")[0]
        if not (
            re.fullmatch(r"[a-z]{2}(?:-[a-z]+)+-[0-9]+_[a-zA-Z0-9]+", pool)
            and re.fullmatch(r"[a-zA-Z0-9]{1,128}", client)
            and re.fullmatch(r"https://[a-z0-9-]+\.auth\." + re.escape(region) + r"\.amazoncognito\.com", domain)
            and re.fullmatch(r"https://[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::[0-9]{1,5})?", origin)
        ):
            raise RuntimeError("Invalid Saathi Cognito settings. Check the pool, app client and HTTPS origins.")
        return cls(pool, client, domain, origin, f"https://cognito-idp.{region}.amazonaws.com/{pool}")

    def cookie_hash(self, request: Request, name: str) -> str:
        cookie = request.cookies.get(name, "")
        if not re.fullmatch(r"[A-Za-z0-9_-]{43}", cookie):
            return ""
        return self.digest(cookie)

    def digest(self, handle: str) -> str:
        # Changing the pool, client or public origin invalidates existing browser sessions.
        value = f"{self.pool_id}\0{self.client_id}\0{self.origin}\0{handle}"
        return hashlib.sha256(value.encode()).hexdigest()

    def check_origin(self, request: Request) -> None:
        if request.headers.getlist("origin") != [self.origin]:
            raise HTTPException(403, "Use the Saathi site to make this request.")


def _session(request: Request) -> Principal | None:
    config = request.app.state.cognito
    if not config or not (digest := config.cookie_hash(request, SESSION)):
        return None
    with store.connect(request.app.state.identity_db) as conn:
        row = conn.execute(
            "SELECT role, care_id FROM auth_sessions WHERE digest = ? AND expires > ?",
            (digest, int(time.time())),
        ).fetchone()
    if row:
        role, care_id = row
        return Principal(role, care_id, storage_key(config.pool_id, care_id))
    return None


def principal(request: Request) -> Principal:
    user = _session(request)
    if not user:
        raise HTTPException(401, "Sign in to continue.")
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        request.app.state.cognito.check_origin(request)
    return user


def _exchange(
    config: Cognito, keys: jwt.PyJWKClient, code: str, verifier: str, nonce: str
) -> tuple[str, str, int]:
    try:
        response = httpx.post(
            config.domain + "/oauth2/token",
            data={
                "grant_type": "authorization_code",
                "client_id": config.client_id,
                "code": code,
                "redirect_uri": config.origin + CALLBACK,
                "code_verifier": verifier,
            },
            timeout=8,
            follow_redirects=False,
        )
        response.raise_for_status()
        token = response.json()["id_token"]
        signing_key = keys.get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            audience=config.client_id,
            issuer=config.issuer,
            options={"require": ["exp", "iat", "sub"], "strict_aud": True},
        )
        if claims.get("token_use") != "id" or claims.get("nonce") != nonce or not claims["sub"]:
            raise ValueError
    except (httpx.HTTPError, jwt.PyJWTError, ValueError, KeyError, TypeError, OverflowError):
        raise HTTPException(401, "Sign-in failed. Start again.") from None

    groups = claims.get("cognito:groups")
    care_id = claims.get("custom:care_id")
    if not isinstance(groups, list) or not all(isinstance(group, str) for group in groups):
        raise HTTPException(403, "Ask an administrator to check your role.")
    roles = [GROUPS[group] for group in groups if group in GROUPS]
    if len(roles) != 1 or not isinstance(care_id, str) or not CARE_ID.fullmatch(care_id):
        raise HTTPException(403, "Ask an administrator to check your care team and role.")
    return roles[0], care_id, min(int(claims["exp"]), int(time.time()) + SESSION_SECONDS)


def _redirect(url: str) -> RedirectResponse:
    return RedirectResponse(url, status_code=303, headers=PRIVATE_HEADERS)


def _login_error(status: int, message: str) -> HTMLResponse:
    # A hosted sign-in brings the browser here directly, outside the React app.
    return HTMLResponse(
        '<!doctype html><html lang="en"><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<title>Saathi sign-in</title><main><h1>Saathi sign-in</h1>'
        f'<p>{escape(message)}</p><a href="/">Return to Saathi</a></main></html>',
        status_code=status,
        headers=PRIVATE_HEADERS,
    )


def install_auth(app: FastAPI, db_path: Path) -> bool:
    config = Cognito.from_env()
    app.state.cognito = config
    app.state.identity_db = db_path

    @app.get("/api/auth/me")
    def me(request: Request):
        user = _session(request)
        return {"enabled": bool(config), "role": user.role if user else None}

    if not config:
        return False

    keys = jwt.PyJWKClient(config.issuer + "/.well-known/jwks.json", timeout=8)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    with store.connect(db_path) as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS auth_logins (
                digest TEXT PRIMARY KEY, state TEXT NOT NULL, nonce TEXT NOT NULL,
                verifier TEXT NOT NULL, expires INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS auth_sessions (
                digest TEXT PRIMARY KEY, role TEXT NOT NULL, care_id TEXT NOT NULL, expires INTEGER NOT NULL
            );
        """)

    @app.get("/api/auth/login")
    def login():
        handle = secrets.token_urlsafe(32)
        state = secrets.token_urlsafe(32)
        nonce = secrets.token_urlsafe(32)
        verifier = secrets.token_urlsafe(32)
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=")
        now = int(time.time())
        with store.connect(db_path, write=True) as conn:
            conn.execute("DELETE FROM auth_logins WHERE expires <= ?", (now,))
            conn.execute("DELETE FROM auth_sessions WHERE expires <= ?", (now,))
            conn.execute(
                "INSERT INTO auth_logins VALUES (?, ?, ?, ?, ?)",
                (config.digest(handle), state, nonce, verifier, now + LOGIN_SECONDS),
            )
        query = urlencode({
            "client_id": config.client_id,
            "response_type": "code",
            "scope": "openid",
            "redirect_uri": config.origin + CALLBACK,
            "state": state,
            "nonce": nonce,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
        })
        response = _redirect(config.domain + "/oauth2/authorize?" + query)
        response.set_cookie(LOGIN, handle, max_age=LOGIN_SECONDS, **COOKIE_OPTIONS)
        return response

    @app.get(CALLBACK)
    def callback(request: Request):
        query = request.query_params
        # Uvicorn reads this scope for access logs when sending the response.
        request.scope["query_string"] = b""
        if "error" in query or any(len(query.getlist(name)) != 1 or not query[name] for name in ("code", "state")):
            return _login_error(400, "Sign-in incomplete. Start again.")
        # Consume the browser-bound state exactly once, even on a failed exchange.
        with store.connect(db_path, write=True) as conn:
            login = conn.execute(
                "DELETE FROM auth_logins WHERE digest = ? AND state = ? AND expires > ? RETURNING verifier, nonce",
                (config.cookie_hash(request, LOGIN), query["state"], int(time.time())),
            ).fetchone()
        if not login:
            return _login_error(400, "Sign-in expired or invalid. Start again.")
        try:
            role, care_id, expires = _exchange(config, keys, query["code"], *login)
        except HTTPException as error:
            return _login_error(error.status_code, error.detail)
        handle = secrets.token_urlsafe(32)
        with store.connect(db_path, write=True) as conn:
            conn.execute("DELETE FROM auth_sessions WHERE digest = ?", (config.cookie_hash(request, SESSION),))
            conn.execute(
                "INSERT INTO auth_sessions VALUES (?, ?, ?, ?)",
                (config.digest(handle), role, care_id, expires),
            )
        response = _redirect(config.origin + "/")
        response.set_cookie(SESSION, handle, max_age=expires - int(time.time()), **COOKIE_OPTIONS)
        return response

    @app.post("/api/auth/logout")
    def logout(request: Request):
        config.check_origin(request)
        with store.connect(db_path, write=True) as conn:
            conn.execute("DELETE FROM auth_sessions WHERE digest = ?", (config.cookie_hash(request, SESSION),))
            conn.execute("DELETE FROM auth_logins WHERE digest = ?", (config.cookie_hash(request, LOGIN),))
        query = urlencode({"client_id": config.client_id, "logout_uri": config.origin + "/"})
        response = _redirect(config.domain + "/logout?" + query)
        response.delete_cookie(SESSION, **COOKIE_OPTIONS)
        return response

    return True
