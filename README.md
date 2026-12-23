# Aeges Browser

Aeges is a full Android web browser. The Android application is the browser interface and uses the Android Chromium WebView engine to load and render public websites directly. Cloudflare is Aeges' backend server; it is not the browser engine and does not replace direct website navigation.

AI assistant functionality is excluded.

## System boundaries

- **Android browser:** rendering, navigation, tab UI, downloads initiated by the browser engine, private profile, permissions, local HTTP cache, and device-only transient state.
- **Cloudflare Workers:** Aeges backend APIs, authentication, search aggregation, crawl coordination, security checks, add-on catalogue services, news aggregation and account/device services.
- **Cloudflare D1:** authoritative central database for accounts, sessions, synced bookmarks/history/reading lists, device records, crawl metadata, preferences and service state.
- **Cloudflare R2:** durable objects such as user-export files and supported server-side download artifacts where applicable.
- **Android local persistence:** cache/offline data and temporary state only. It is not the authoritative cross-device browser database. Sensitive credentials must use Android Keystore encryption locally; never upload plaintext passwords.

## AEGIS feature adaptation

The AEGIS Knowledge Engine is the source for the backend capabilities being adapted: multi-source metasearch and ranking, autocomplete and search categories, crawling/content extraction, download coordination, news feeds, add-on catalogue and permission metadata, privacy controls, safe-browsing checks, TTL caching, and device/relay coordination. Render-specific self-pinging/sleep logic and Google OAuth are not carried over. Aeges uses its own email/password identity system.

## Development

- Web/backend checks: `npm install && npm run check`
- Android debug build: `gradle --no-daemon :app:assembleDebug`

Cloudflare deployment and APK publication remain disabled until feature implementation, migrations, security checks and device testing pass.
