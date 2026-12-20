import base64
import hashlib
import time
from urllib.parse import parse_qsl, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from server import identity, store


ORIGIN = "https://saathi.example"
DOMAIN = "https://saathi-test.auth.ap-south-1.amazoncognito.com"
POOL = "ap-south-1_Example"
ISSUER = f"https://cognito-idp.ap-south-1.amazonaws.com/{POOL}"
CLIENT = "testclient"
CONFIG = {
    "SAATHI_COGNITO_POOL_ID": POOL,
    "SAATHI_COGNITO_CLIENT_ID": CLIENT,
    "SAATHI_COGNITO_DOMAIN": DOMAIN,
    "SAATHI_PUBLIC_ORIGIN": ORIGIN,
}


@pytest.fixture
def configured(monkeypatch):
    for key, value in CONFIG.items():
        monkeypatch.setenv(key, value)


def test_demo_has_no_external_login(monkeypatch, tmp_path):
    for key in CONFIG:
        monkeypatch.delenv(key, raising=False)
    app = FastAPI()
    assert identity.install_auth(app, tmp_path / "demo.sqlite3") is False
    with TestClient(app) as browser:
        assert browser.get("/api/auth/me").json() == {"enabled": False, "role": None}
        assert browser.get("/api/auth/login").status_code == 404


@pytest.mark.parametrize(("setting", "value"), [
    ("SAATHI_COGNITO_POOL_ID", ""),
    ("SAATHI_COGNITO_CLIENT_ID", None),
    ("SAATHI_COGNITO_DOMAIN", DOMAIN + ".untrusted.test"),
    ("SAATHI_COGNITO_DOMAIN", DOMAIN.replace("ap-south-1", "us-east-1")),
    ("SAATHI_PUBLIC_ORIGIN", "http://saathi.example"),
    ("SAATHI_PUBLIC_ORIGIN", ORIGIN + "/redirect"),
    ("SAATHI_PUBLIC_ORIGIN", ORIGIN + "@untrusted.test"),
])
def test_misconfiguration_cannot_fall_back_to_demo(configured, monkeypatch, tmp_path, setting, value):
    if value is None:
        monkeypatch.delenv(setting)
    else:
        monkeypatch.setenv(setting, value)
    with pytest.raises(RuntimeError):
        identity.install_auth(FastAPI(), tmp_path / "db")


@pytest.fixture(scope="module")
def signing_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture
def browser(configured, monkeypatch, tmp_path, signing_key):
    app = FastAPI()
    assert identity.install_auth(app, tmp_path / "db")

    @app.api_route("/protected", methods=["GET", "POST"])
    def protected(request: Request):
        return identity.principal(request).storage_key

    def jwks(client):
        assert client.uri == ISSUER + "/.well-known/jwks.json"
        key = jwt.algorithms.RSAAlgorithm.to_jwk(signing_key.public_key(), as_dict=True)
        return {"keys": [{**key, "kid": "local", "alg": "RS256", "use": "sig"}]}

    def unexpected_exchange(*args, **kwargs):
        pytest.fail("Unexpected call to the token endpoint")

    monkeypatch.setattr(jwt.PyJWKClient, "fetch_data", jwks)
    monkeypatch.setattr(httpx, "post", unexpected_exchange)
    with TestClient(app, base_url=ORIGIN, follow_redirects=False) as client:
        yield client


def begin(browser):
    response = browser.get("/api/auth/login")
    assert response.status_code == 303
    assert response.headers["location"].startswith(DOMAIN + "/oauth2/authorize?")
    for flag in ("Secure", "HttpOnly", "SameSite=lax", "Path=/"):
        assert flag in response.headers["set-cookie"]
    query = dict(parse_qsl(urlsplit(response.headers["location"]).query))
    assert query["redirect_uri"] == ORIGIN + identity.CALLBACK
    assert query["client_id"] == CLIENT and query["scope"] == "openid"
    assert query["response_type"] == "code" and query["code_challenge_method"] == "S256"
    return query


def sign_in(browser, monkeypatch, signing_key, **overrides):
    params = begin(browser)
    now = int(time.time())
    claims = {
        "sub": "example", "iat": now, "exp": now + 600,
        "iss": ISSUER, "aud": CLIENT, "token_use": "id", "nonce": params["nonce"],
        "custom:care_id": "team_1", "cognito:groups": ["saathi-patient"],
        **overrides,
    }
    token = jwt.encode(claims, signing_key, algorithm="RS256", headers={"kid": "local"})

    def exchange(url, *, data, timeout, follow_redirects):
        assert url == DOMAIN + "/oauth2/token"
        assert not follow_redirects and timeout <= 10
        verifier = data.pop("code_verifier")
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
        assert challenge.rstrip(b"=").decode() == params["code_challenge"]
        assert data == {
            "code": "example-code", "client_id": CLIENT, "grant_type": "authorization_code",
            "redirect_uri": ORIGIN + identity.CALLBACK,
        }
        return httpx.Response(200, json={"id_token": token}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", exchange)
    response = browser.get(identity.CALLBACK, params={"code": "example-code", "state": params["state"]})
    assert token not in response.text + str(response.headers)
    return response


def test_sessions_are_bound_to_team_and_revoked_on_logout(browser, monkeypatch, signing_key):
    assert browser.get("/api/auth/me").json() == {"enabled": True, "role": None}
    assert browser.get("/protected").status_code == 401
    response = sign_in(browser, monkeypatch, signing_key)
    assert response.status_code == 303 and response.headers["location"] == ORIGIN + "/"
    assert response.headers["referrer-policy"] == "no-referrer"
    for flag in ("Secure", "HttpOnly", "SameSite=lax", "Path=/"):
        assert flag in response.headers["set-cookie"]
    assert browser.get("/api/auth/me").json() == {"enabled": True, "role": "patient"}
    team = browser.get("/protected").json()
    assert team == identity.storage_key(POOL, "team_1")
    assert team.startswith("cognito:") and "team_1" not in team
    assert team != identity.storage_key(POOL, "team_2")
    assert team != identity.storage_key("us-east-1_Example", "team_1")
    for path in ("/api/auth/logout", "/protected"):
        assert browser.post(path).status_code == 403
        assert browser.post(path, headers={"Origin": "https://wrong.example"}).status_code == 403
    assert browser.post("/protected", headers={"Origin": ORIGIN}).status_code == 200
    original = browser.cookies[identity.SESSION]
    result = browser.post("/api/auth/logout", headers={"Origin": ORIGIN})
    assert result.status_code == 303
    assert result.headers["location"].startswith(DOMAIN + "/logout?")
    assert identity.SESSION not in browser.cookies
    browser.cookies.set(identity.SESSION, original)
    assert browser.get("/protected").status_code == 401


def test_one_time_browser_bound_state(browser, monkeypatch, signing_key):
    params = begin(browser)
    query = {"code": "any", "state": params["state"]}
    assert browser.get(identity.CALLBACK, params={**query, "state": "wrong"}).status_code == 400
    browser.cookies.clear()
    assert browser.get(identity.CALLBACK, params=query).status_code == 400
    result = sign_in(browser, monkeypatch, signing_key)
    assert result.status_code == 303
    assert browser.get(result.request.url).status_code == 400


def test_expiry_and_shared_team(browser, monkeypatch, signing_key, tmp_path):
    result = sign_in(browser, monkeypatch, signing_key, **{"cognito:groups": ["other", "saathi-primary"]})
    assert result.status_code == 303
    assert browser.get("/api/auth/me").json() == {"enabled": True, "role": "primary"}
    assert browser.get("/protected").json() == identity.storage_key(POOL, "team_1")
    with store.connect(tmp_path / "db", write=True) as conn:
        conn.execute("UPDATE auth_sessions SET expires=0")
    assert browser.get("/protected").status_code == 401
    params = begin(browser)
    with store.connect(tmp_path / "db", write=True) as conn:
        conn.execute("UPDATE auth_logins SET expires=0")
    assert browser.get(identity.CALLBACK, params={"code": "example-code", "state": params["state"]}).status_code == 400


@pytest.mark.parametrize(("changes", "status"), [
    ({"iss": ISSUER + ".invalid"}, 401),
    ({"aud": "another-client"}, 401),
    ({"exp": 1}, 401),
    ({"token_use": "access"}, 401),
    ({"nonce": "wrong"}, 401),
    ({"custom:care_id": None}, 403),
    ({"custom:care_id": "unsafe/path"}, 403),
    ({"cognito:groups": ["saathi-covering", "saathi-primary"]}, 403),
    ({"cognito:groups": ["unassigned"]}, 403),
    ({"cognito:groups": "saathi-patient"}, 403),
])
def test_invalid_claims_never_authenticate(browser, monkeypatch, signing_key, changes, status):
    assert sign_in(browser, monkeypatch, signing_key, **changes).status_code == status
    assert browser.get("/protected").status_code == 401


def test_forged_signature_never_authenticates(browser, monkeypatch):
    fake = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    assert sign_in(browser, monkeypatch, fake).status_code == 401
    assert browser.get("/protected").status_code == 401


def test_provider_errors_do_not_leak_authorization_details(browser, monkeypatch):
    params = begin(browser)
    denied = browser.get(identity.CALLBACK, params={"error": "access_denied", "error_description": "internal"})
    assert denied.status_code == 400
    assert "internal" not in denied.text

    def offline(*args, **kwargs):
        raise httpx.TimeoutException("private diagnostics")

    monkeypatch.setattr(httpx, "post", offline)
    query = {"code": "private-code", "state": params["state"]}
    failure = browser.get(identity.CALLBACK, params=query)
    assert failure.status_code == 401
    assert "private" not in failure.text
    assert 'href="/"' in failure.text
    assert failure.headers["referrer-policy"] == "no-referrer"
    assert failure.headers["cache-control"] == "no-store"
    assert browser.get(identity.CALLBACK, params=query).status_code == 400
    assert browser.get("/protected").status_code == 401
