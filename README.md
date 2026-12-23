# Browser

A full-stack browser project with a Cloudflare-hosted application/server layer. AI features are excluded; the browser itself remains in scope.

## Cloudflare server

The Cloudflare Worker serves the browser's static application and its same-origin API. The API currently includes:

- `GET /api/v1/health` — backend health/version check.
- `GET /api/v1/search?q=...` — validates a search query and redirects to DuckDuckGo.
- Unknown API routes return JSON 404 responses.
- Cross-origin API requests are rejected when an Origin header is present.
- API responses use no-store caching and defensive response headers.

## Deploy to Cloudflare

Deployment is enabled directly in `.github/workflows/check.yml` with the code-level `CLOUDFLARE_DEPLOY_ENABLED = true` switch. It runs automatically on pushes to `main` after checks pass, and can also be started manually. Pull requests run checks but do not deploy.

In GitHub repository Settings → Secrets and variables → Actions, add these two repository secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

No Cloudflare deployment-enable variable is required. Keep the token and account ID in GitHub Secrets; never put either in browser code or public repository variables.

### API token permissions

For the first deployment, because Wrangler may need to create the Worker named `aeges-browser`, give the account-owned API token **Workers Admin** at the account's Workers product scope. This is the current minimum role that can create a Worker. Once the Worker exists, the token can be narrowed to **Workers Editor** scoped only to `aeges-browser` for subsequent deployments.

If the token UI exposes the legacy permission groups instead of the newer Workers roles, use **Account → Workers Scripts → Edit** for script deployment. Add **Zone → Workers Routes → Edit** only if you later attach or change a custom domain/route through Wrangler. This project currently deploys to the Worker's `workers.dev` address, so zone route permission is not needed for the current configuration.

Do not grant DNS, billing, user administration, KV, R2, D1, Workers AI, or broad account permissions for this current deployment.

For local development:

```sh
npm install
npm run dev
```

## Browser implementation

The existing browser UI and its non-AI feature set remain in scope: tabs, navigation, address/search, bookmarks, history, quick access, downloads, private browsing, themes, keyboard shortcuts, responsive layout and offline application shell. These are not being removed.

The current repository is the web interface and Cloudflare-hosted server foundation. The full browser implementation must continue beyond the current embedded-page prototype, including a real browsing surface/engine, functional downloads, isolated private sessions, browser permission handling, and persistent browser data. AI/assistant features remain excluded.

## Data and privacy

The current prototype stores bookmarks, shortcuts, history and theme locally. Its current private toggle is not yet an isolated browser profile; proper private-session isolation remains part of the browser implementation.
