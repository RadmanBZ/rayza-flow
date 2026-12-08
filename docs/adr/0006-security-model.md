# 6. Security model

- Status: accepted
- Date: 2026-12-08

| Concern | Decision |
|---|---|
| Sessions | Opaque 256-bit token in an `httpOnly`, `SameSite=Strict` cookie; only its SHA-256 is stored. 12 h lifetime, 10 s cache so logout and role changes apply quickly |
| Passwords | argon2id; unknown emails verify against a dummy hash so timing does not reveal accounts; lockout after 5 failures; 10 logins/min per IP |
| CSRF | Writes need the custom `X-Rayza-CSRF` header (never sent cross-site without a CORS preflight, which is never granted) and, when present, a matching `Origin` |
| Roles | `viewer` < `editor` < `owner`, checked on every route; credentials and audit are owner-only |
| Secrets | AES-256-GCM, key derived with HKDF from `VAULT_KEY`, random IV per secret, auth tag verified on read. Only non-secret fields (base URL, header name) are ever returned. Decrypted only inside the worker for the step that uses them |
| Webhooks | Unguessable 144-bit path, optional HMAC-SHA256 over `timestamp.body` with 5-minute tolerance and constant-time compare; per-IP rate limit; paused workflows return `409` |
| Outbound calls (SSRF) | `http`/`https` only, no credentials in URLs, DNS-resolved targets in private, loopback, link-local (cloud metadata) and CGNAT ranges are blocked unless the operator sets `ALLOW_PRIVATE_NETWORK`. Redirects are not followed |
| Code execution | None. Expressions are a non-Turing-complete path language (ADR 4) |
| Resource limits | 1 MB request bodies, 256 KB stored HTTP responses, 512 KB per step checkpoint, per-step timeouts, bounded retries and claims |
| Integrity | `audit_log` and `run_events` are protected by triggers (no update; audit also no delete); CHECK constraints on run and dead-letter state |
| Headers | Strict CSP (`script-src 'self'`), `frame-ancestors 'none'`, HSTS behind HTTPS, `no-store` on API responses, cookie and auth headers redacted from logs |
