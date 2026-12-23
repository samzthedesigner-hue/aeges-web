# Browser

A browser-interface prototype being developed from the former AEGES web-app repository. AI features have intentionally been removed from this stage.

## Current scope

- Responsive browser workspace and start page
- Address bar with DuckDuckGo search fallback
- Tab creation, switching and closing
- Back, forward, reload and home controls
- Bookmarks and quick links
- Local browsing history
- Private-session toggle (does not persist visited pages)
- Downloads panel for files created by the app
- Dark/light appearance
- Installable PWA shell and offline caching of the app interface
- Keyboard shortcuts: Ctrl/Cmd+L (address bar), Ctrl/Cmd+T (new tab), Ctrl/Cmd+W (close tab)

## Important browser-engine limitation

This repository currently contains a web application, not a standalone browser engine. Websites that permit embedding can appear in the page preview. Many major sites deliberately block iframe embedding through CSP or X-Frame-Options; the **Open full page** action opens those sites in a normal browser tab. A web page cannot bypass those browser security policies or become a full browser by itself.

To deliver full Chrome-like browsing, this interface will need to be packaged with a real browser engine (for example, Android WebView for Android and an appropriate desktop shell/engine for desktop). That is a planned architectural step, not something this web-only prototype pretends to have solved.

## Run locally

Serve this directory over HTTP (service workers require localhost or HTTPS). For example:

`python -m http.server 8000`

Then open `http://localhost:8000`.

## Data and privacy

Bookmarks, shortcuts, history and theme are stored in this browser's local storage. Private mode prevents new visits from being added to persistent history; it is not a network anonymity service and does not hide activity from websites, network operators or the hosting provider. The current app does not proxy traffic, collect browsing data on a server, or connect to an AI provider.

## Next engineering stage

- Add a native browser shell and embedded browser engine.
- Replace the temporary embedded-page preview with engine-backed navigation.
- Add proper download handling, permission controls, session restoration and tests.
- Design backend sync only after the local browser core and security model are established.
