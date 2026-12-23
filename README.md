# Aeges Browser

Aeges is a full Android web browser. The Android application is the browser interface and uses the Android Chromium WebView engine to load and render public websites directly. Cloudflare is Aeges' backend server; it is not the browser engine and does not replace direct website navigation.

AI assistant functionality is excluded.

## System boundaries

- **Android browser:** direct website rendering and navigation, tabs and session restore, private profile, site permission prompts, downloads, file uploads, reader mode, dark mode, screenshots, and local browser-engine cache.
- **Cloudflare Workers:** account APIs, metasearch and autocomplete, bounded crawl execution, URL threat-feed checks, news aggregation, filter-list delivery, add-on catalogue and device management.
- **Cloudflare D1:** intended authoritative database for accounts, sessions, synced bookmarks/visited-page and search history/reading lists, search preferences, devices, crawl metadata, add-on settings, device-bound sessions and rate-limit state.
- **Android local persistence:** limited to device-specific state and caches, including the encrypted session token, tab restore state, download records, browser-engine data and a cached ad-block domain list. It is not the authoritative cross-device browser database.
- **Cloudflare R2:** not currently used; reserved for a future need for durable user-export or server-side download objects.

## Implemented backend capabilities

- Thirty-nine configured search adapters across general web, programming, academic papers, books, news and social sources, plus dedicated image and video search, with relevance ranking and duplicate URL removal.
- Search autocomplete from Wikipedia and DuckDuckGo suggestion endpoints.
- RSS news aggregation across general, technology, science, programming and academic feeds, with edge caching and trending-topic extraction.
- Bounded same-origin URL crawling and topic crawling, robots.txt checks, content extraction and D1 indexing.
- URL checks against OpenPhish and Phishing.Database community feeds. A clean result means only that no match was found in the feeds that responded; it is not a guarantee of safety.
- Cached domain filter delivery based on the StevenBlack hosts list, with cache statistics and targeted cache clearing for Aeges-managed entries.
- Email/password account creation and login, password changes, hashed passwords, hashed bearer-session storage, logout, device-bound session revocation, authentication rate limiting and per-IP API rate limiting.
- Account-owned bookmarks, history, reading-list records, device registration/removal with device-bound session revocation and built-in add-on settings.

## Android browser capabilities

- Chromium WebView rendering with an Aeges start page, quick links, synced bookmark shortcuts, multi-tab navigation and local tab-session restoration.
- Private browsing in a separate WebView data-directory process.
- Cloudflare-backed bookmarks, visited-page and search history, reading list, search preferences and account/device operations.
- Browser downloads through Android DownloadManager, including site cookies and user-agent headers, pre-download threat-feed checks, progress status, open and remove controls.
- Per-site camera, microphone and location permission decisions with a site-permission manager; website file uploads through Android's document picker.
- Built-in ad/tracker blocking, reader mode, dark mode and page screenshots.
- Search category selection (including images and videos), autocomplete, category-based news and trending topics, URL safety checks, cache controls and built-in add-on management.

## Current limitations and prerequisites

- The Worker currently has no D1 database binding in wrangler.jsonc. Authenticated sync, account, add-on and crawl APIs deliberately fail closed until a real D1 database is created, its actual ID is bound as DB, and migrations 0001 through 0009 are applied.
- Email verification and password-reset delivery are not implemented. No email provider has been configured, so the current email/password account flow does not claim to verify mailbox ownership or provide recovery.
- Add-ons currently mean the built-in Aeges features above. Arbitrary third-party browser extensions and an external add-on repository are not implemented; Android WebView does not provide the same extension runtime as desktop Chromium.
- Search and threat-feed providers are external services. Availability, rate limits and their terms can vary; each provider is isolated so one failure does not invalidate every search.
- Downloads use Android DownloadManager; Aeges does not yet provide its own pause/resume engine or full-page video extraction.
- Cache counters are isolate-local diagnostics, not a global Cloudflare cache analytics service.
- CI builds are not a substitute for testing on physical Android devices. Device-level verification remains outstanding.

## Development and verification

- Web/backend checks: npm install && npm run check
- Android debug build: gradle --no-daemon :app:assembleDebug

Cloudflare deployment and APK publication remain disabled. No backend deployment or physical-device test has been performed as part of this implementation work.
