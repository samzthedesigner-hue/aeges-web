# Browser

A browser application prototype with a Cloudflare Workers backend. AI functionality is intentionally excluded.

## Cloudflare backend

The Cloudflare Worker serves the app's static files and provides a small same-origin API:

- `GET /api/v1/health` — backend health/version check.
- `GET /api/v1/search?q=...` — validates a search query and redirects to DuckDuckGo.
- Unknown API routes return JSON 404 responses.
- Cross-origin API requests are rejected when an Origin header is present.
- API responses use no-store caching and defensive response headers.

The Worker deliberately does **not** proxy arbitrary websites. An unrestricted proxy would create serious SSRF, abuse, privacy and bandwidth risks, and it would not solve browser-engine limitations.

## Deploy to Cloudflare

1. Create a Cloudflare API token with permission to deploy Workers and manage Workers scripts for the intended account.
2. In GitHub repository Settings → Secrets and variables → Actions, add:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
3. Push to `main` or run the **Browser checks and Cloudflare deploy** workflow manually.
4. The Worker will be deployed as `aeges-browser` to the account's Workers environment. Cloudflare will provide a `workers.dev` URL if enabled for the account.

Do not put Cloudflare credentials in frontend files, repository code, or public variables.

For local development, install dependencies and run:

```sh
npm install
npm run dev
```

## Browser-engine limitation — important

This repository's current interface is a web app/PWA. A web page cannot bypass another website's `Content-Security-Policy: frame-ancestors` or `X-Frame-Options` rules. Cloudflare cannot remove those restrictions for a browser client.

Therefore, this deployment does not yet provide Chrome-equivalent access to every website inside the app's embedded preview. The correct next step for a real browser is a native application shell with an actual browser engine (Android System WebView/Chromium on Android, and a corresponding engine for desktop). The browser UI and Cloudflare backend can then communicate while the engine loads websites directly, preserving each website's own cookies, JavaScript, redirects, navigation and security boundaries.

Do not implement a general-purpose server-side URL proxy as a substitute for a browser engine.

## Current web-app features

- Responsive browser workspace and start page
- Address/search bar, tabs, back/forward/reload/home
- Bookmarks, quick links and local history
- Basic private-session toggle
- Dark/light appearance
- PWA shell and offline caching of app assets
- Keyboard shortcuts

## Data and privacy

Bookmarks, shortcuts, history and theme are stored in local browser storage. Private mode currently prevents new visits from being persisted to the app's history; it is not a full private browsing profile and does not hide activity from websites, networks or service providers. Do not treat this prototype's private toggle as equivalent to Chrome Incognito.
