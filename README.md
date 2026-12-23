# Aeges Browser

Aeges is an Android browser application with a native Android interface and Chromium-based Android System WebView rendering engine. The Android app is the browser; it visits public websites directly. Cloudflare is the Aeges backend that supports account, search, crawling, download, sync and browser-service features. The browser is not rendered remotely on Cloudflare.

AI features are intentionally excluded.

## Architecture

- **Android app:** native browser interface and rendering engine; tabs, navigation, website permissions, private profile, local web cache, native downloads and browser interactions.
- **Cloudflare Worker:** Aeges API, authentication, search aggregation, crawler coordination, news, add-on catalogue/permissions, security checks, device relay and sync.
- **Cloudflare D1:** authoritative backend database for users, sessions, devices, preferences, browser sync events, one-hour/1,000-entry search cache, crawled pages and jobs, downloads, news, add-ons, relay operations, privacy state and threat-domain records.
- **Cloudflare R2:** server-side file storage for downloads and other backend-owned files.
- **Android SQLite:** client-side cache and local-only browser-engine state. It is not the authoritative cloud database. Passwords and session secrets must never be stored as plaintext or copied into shared browser sync records.
- **PWA/web shell:** optional companion surface only; not the primary browser runtime.

## Ported AEGIS capabilities

The AEGIS Knowledge Engine feature set is being adapted to Cloudflare Workers and D1 rather than deploying its Flask/Python/Render implementation unchanged.

- Meta-search categories: general, programming, academic, books, social, news and education; 30+ provider adapters across the AEGIS categories; up to 15 concurrent provider queries, deduplication, relevance ranking, Wikipedia/DuckDuckGo autocomplete, Wikimedia Commons/Open Library/Gutendex image search, Internet Archive video search and search-source discovery.
- Web crawling: robots.txt checks, robots.txt-aware crawling with a two-second request delay, bounded same-origin topic crawling (up to 50 pages and depth 3 when the optional crawl queue is bound), content/metadata extraction, link discovery, indexed storage and crawl-job status/search. A scheduled recovery pass resumes interrupted non-queue jobs.
- Downloads: server-managed download jobs, safe URL validation, R2 multipart object storage, persisted progress, pause/resume/cancel, a 500 MB cap, safe redirect validation and file retrieval. The optional download queue continues large files across Worker invocations.
- News: All configured AEGIS RSS/Atom feeds across general, technology, science, programming and academic categories; parallel scheduled refresh every 15 minutes and trending feed.
- Authentication: Aeges-owned email/password accounts, PBKDF2 password hashing, bearer sessions, logout/revocation, password change/reset and email-verification token workflows. No Supabase, Firebase, Google OAuth or external authentication database.
- Add-ons: built-in/catalogue entries, search/sort/popularity/rating, install/uninstall/toggle and per-user permission grants/revocations. The backend exposes a client-delegation contract but does not evaluate arbitrary scripts. A complete sandboxed Android extension execution runtime remains a separate browser integration gap.
- Privacy/security: per-device incognito state, data clearing, URL threat-list checks populated from the URLhaus host feed (refreshed at most every six hours), request rate limiting and SSRF-aware server-side fetch validation.
- Android relay: persistent operation queue, device registration/heartbeat/disconnect, sync push/pull, session and preference sync.
- Cache and lifecycle: D1-backed search cache metrics/clear operations, device heartbeats and server health. Render-specific self-pinging and sleep threads are not carried over: Cloudflare manages Worker instance lifecycle and scaling.

## API

All new endpoints use /api/v1. Legacy AEGIS /api/... aliases are retained where applicable.

- Auth: POST /auth/register, /auth/login, /auth/logout, /auth/verify-email, /auth/password/change, /auth/password/reset/request, /auth/password/reset; GET /auth/me.
- Search: GET /search?q=...&type=all|general|programming|academic|books|social|news|education&page=1&limit=20, /search/sources, /autocomplete?q=..., /search/images?q=..., /search/videos?q=....
- Crawl: POST /crawl, POST /crawl/topic, GET /crawl/jobs, DELETE /crawl/jobs, GET /crawl/search?q=....
- Downloads: POST /downloads, GET /downloads, GET /downloads/:id, GET /downloads/:id/file, POST /downloads/:id/pause, /resume and /cancel. Cloud downloads use R2 multipart uploads with persisted progress and a 500 MB limit; an optional Cloudflare Queue continues large jobs across Worker invocations.
- News: GET /news?category=...&limit=..., GET /news/trending; scheduled refresh every 15 minutes.
- Add-ons: GET /addons/list, /addons/repository, POST /addons/install, /addons/uninstall, /addons/toggle, /addons/permissions, /addons/execute.
- Device/relay: POST /register, /heartbeat, /disconnect, /relay/sync, GET /relay/status, /relay/pending, POST /relay/ack, /relay/clear.
- Browser data: GET|POST|DELETE /bookmarks, GET|DELETE /history, GET|POST|DELETE /reading-list, POST /reading-list/read.\n- Sync: POST /sync/push, GET /sync/pull, GET|PUT /preferences, GET|PUT /sessions.
- Privacy/security/cache: /privacy/incognito, /privacy/clear-data, /security/check-url, /cache/stats, admin-protected /cache/clear.

Authenticated endpoints require Authorization: Bearer <session-token>. Passwords are salted and PBKDF2-hashed; session tokens are random and only their SHA-256 hashes are stored. Email verification/reset tokens are hashed in D1. Configure an EMAIL_DELIVERY Worker service binding if email delivery is required; the authentication database remains Aeges-owned. Without a delivery binding, tokens are queued but the email cannot be sent.

## Cloudflare provisioning

Apply migrations/0001_browser_core.sql and migrations/0002_aegis_backend.sql to a D1 database. Bind it as DB. Create an R2 bucket and bind it as FILES. The D1/R2 binding examples are commented in wrangler.jsonc because a real D1 database ID and bucket must be provisioned in the target Cloudflare account. Do not insert fabricated resource IDs. Optional Cloudflare Queues: aeges-downloads and aeges-crawl (producer/consumer bindings are commented in wrangler.jsonc). Optional Worker bindings: EMAIL_DELIVERY (Aeges email delivery service), ADMIN_TOKEN (secret for administrative routes), and PUBLIC_APP_ORIGIN.

The Android app now connects to the Worker for account sign-in/registration, AEGIS meta-search and news, cloud bookmarks/history/reading list, crawl requests, add-on catalogue/permissions, cloud download requests, URL reputation checks, device heartbeat and browser-session sync. Set the Worker HTTPS URL in the app's Cloudflare backend setting after provisioning. The Worker can serve the optional static companion UI, but ordinary website navigation remains direct from the Android browser to the destination website.

## Development and verification

    npm install
    npm run check
    gradle --no-daemon :app:assembleDebug

GitHub Actions runs source checks and Android builds. Cloudflare deployment remains disabled until backend bindings, Android integration, feature verification and browser acceptance testing are complete.
