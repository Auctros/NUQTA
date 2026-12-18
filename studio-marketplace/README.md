# NUQTA Studio Marketplace

The marketplace UI lives in NUQTA. This directory contains versioned studio packages and the Cloudflare Worker that serves them.

## Storage and release model

- R2 bucket: `nuqta-studio-packages` (`catalog.json` plus immutable `packages/<id>/<version>.json` objects).
- Worker: `nuqta-studio-marketplace` exposes public read routes and a token-protected release route.
- There is no database for the initial curated catalog. The catalog is small and is rewritten atomically as one R2 object by the single publisher flow.
- Downloaded packages are validated JSON: declarative blocks or data-only native manifests that reference an explicitly allowlisted renderer already bundled with NUQTA. The app validates their schema and SHA-256 digest before storing them locally. Packages cannot supply JavaScript, network URLs, or arbitrary permissions.
- The native `drawing` manifest registers the existing bundled Drawing Studio; it does not include its React implementation or move its habit, project, artwork, or session data.
- User installations, notes, and app records stay on the device and are never uploaded by the marketplace.

## One-time Cloudflare setup

After Wrangler reports the intended account with `npx wrangler@4 whoami`:

```powershell
npx wrangler@4 r2 bucket create nuqta-studio-packages
npx wrangler@4 secret put PUBLISH_TOKEN --config studio-marketplace/wrangler.toml
npx wrangler@4 deploy --config studio-marketplace/wrangler.toml
```

Keep the generated publisher token outside Git. Configure `VITE_STUDIO_MARKETPLACE_URL` in the app's deployment environment to the Worker URL, such as `https://nuqta-studio-marketplace.<account-subdomain>.workers.dev`.

## Local preview and publishing

Copy `.dev.vars.example` to `.dev.vars` and use a private development token, then run:

```powershell
npx wrangler@4 dev --config studio-marketplace/wrangler.toml
```

Publish a package using `STUDIO_MARKETPLACE_API_URL` and `STUDIO_MARKETPLACE_PUBLISH_TOKEN` environment variables:

```powershell
node studio-marketplace/scripts/publish.mjs studio-marketplace/packages/rituals.json
```

The Worker refuses an existing `(studio id, version)` pair. Publish an update by increasing the package's semantic version; users see it as an available update and choose when to install it.
