# Aeges Browser

Aeges is being built as an Android browser application with a native Android app shell and Chromium-based Android System WebView browsing engine. The web interface is a design/prototype surface only; it is not the primary browser runtime. An optional PWA may be retained as a companion interface, not as a replacement for the app.

AI assistant functionality is intentionally excluded.

## Architecture

- **Android app:** native application, Chromium-based WebView engine, tab management, navigation, permissions, downloads, private profiles, ad blocking, local browsing data, and user-controlled crawling.
- **Local database:** SQLite on-device is the primary source for bookmarks, history, tabs, downloads, reading list, permissions, settings and crawl index. Password secrets are encrypted with an Android Keystore-backed AES-GCM key and must never be synced as plaintext.
- **Cloudflare:** Worker server/API for account and device coordination, optional selected-data sync, crawl job coordination and future browser services.
- **Cloudflare D1:** remote relational database for account metadata, devices, bookmarks, reading-list data, sync cursors and crawl metadata/index. Schema is in `migrations/0001_browser_core.sql`. It is not yet bound to the Worker: create the D1 database and bind its ID in `wrangler.jsonc` before enabling remote sync.
- **PWA:** optional companion only; no requirement to use a website as the main browser.

## Local development

Android build:

```sh
gradle :app:assembleDebug
```

Web prototype checks:

```sh
npm install
npm run check
```

## Build/deploy policy

GitHub Actions runs source checks and an Android debug build. Cloudflare deployment is deliberately disabled while browser implementation and verification are in progress. Do not deploy the Worker or publish a testing APK until the browser acceptance checklist is complete.

## Browser implementation status

The Android project foundation is present. Current native work includes WebView-based page rendering, basic multi-tab switching, address/search navigation, downloads through Android DownloadManager, a starter request-blocking list, local SQLite storage, an Android Keystore encryption utility, and a foreground user-initiated crawl service.

This is not yet a complete browser. Remaining work includes robust private-profile isolation, complete tab/session restore, bookmarks/history/download manager UI, site permission controls, password manager integration and autofill, desktop/mobile site mode, tab groups and suspension, reading/offline mode, maintained filter-list updates and exceptions, deeper bounded crawling with full robots.txt parsing and controls, cloud authentication/sync APIs, D1 provisioning/binding, data export/import, accessibility/polish, and device/runtime testing.

The crawler must remain user-initiated, bounded, same-origin by default, rate-limited, and respectful of robots.txt. Do not turn it into an unrestricted crawler or proxy. The foreground service is for visible long-running user tasks, not silent background tracking.
