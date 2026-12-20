# Optional Cognito sign-in

Use fictional data. For the local role-switching demo, leave all four settings unset. For separate accounts, configure the server with all four. An incomplete configuration stops startup.

```sh
SAATHI_COGNITO_POOL_ID=ap-south-1_Example
SAATHI_COGNITO_CLIENT_ID=exampleclient
SAATHI_COGNITO_DOMAIN=https://example.auth.ap-south-1.amazoncognito.com
SAATHI_PUBLIC_ORIGIN=https://saathi.example.org
```

1. Create an administrator-provisioned user pool with a Cognito domain and an immutable string attribute `custom:care_id`. Disable self-registration. Give the **public** app client read access to this attribute and deny client writes. Check every other app client in the pool for write access too.
2. Enable authorization code flow with the `openid` scope, no client secret, callback `https://saathi.example.org/api/auth/callback` and sign-out URL `https://saathi.example.org/`. Substitute your own HTTPS origin throughout. Preserve the browser’s Origin header, disable caching on API routes and omit callback query strings and cookies from proxy and application logs.
3. Assign each user exactly one role group from `saathi-patient`, `saathi-primary`, `saathi-covering` and `saathi-caretaker`. Generate a unique random care ID per patient, e.g. with `secrets.token_urlsafe(24)`. Use the same ID for that patient and their authorized team only. IDs accept 1–128 ASCII letters, digits, underscores or hyphens. Reusing an ID within a pool grants access to the same journey. This demo supports one team per account.

Sign in from separate browser profiles for each role. FastAPI uses PKCE and a one-time, ten-minute login state. It checks the ID token against the pool’s signing keys, issuer, audience, expiration and nonce, then discards the tokens. The browser receives an opaque Secure, HttpOnly session cookie. The SQLite session expires with the ID token or after one hour, whichever comes first. Role changes and disabling an account can take that long to apply. Signing out deletes this browser’s session and opens Cognito’s logout endpoint. Protect the SQLite file and use a single persistent database across restarts.

Run `uv run --frozen pytest -q tests/test_identity.py` for offline tests with locally signed tokens and mocked Cognito endpoints.
