# D3COY Verify — Cloudflare Worker

This project is configured for the live Worker URL:
`https://d3coy-verify.bloxdionewyear.workers.dev/`

It is a **Cloudflare Worker deployment**, not a Cloudflare Pages Functions deployment.

## Deploy

From the project root (Node.js 20+):

```bash
npm install --save-dev wrangler
npx wrangler login
npx wrangler deploy
```

Do not use `wrangler pages deploy`. The Worker entry point is `src/index.js`; static pages are in `public/`.

## Cloudflare secrets and variables

In Cloudflare Dashboard → Workers & Pages → `d3coy-verify` → Settings → Variables and Secrets, set:

- `DISCORD_CLIENT_ID` — Discord application Client ID
- `DISCORD_CLIENT_SECRET` — Discord OAuth2 Client Secret (mark as Secret)
- `DISCORD_REDIRECT_URI` — `https://d3coy-verify.bloxdionewyear.workers.dev/api/auth/callback`
- `SESSION_SECRET` — long random secret (at least 32 random bytes; mark as Secret)

You can also set secrets from a terminal, one command at a time:

```bash
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put SESSION_SECRET
```

Do not put secret values in source files, GitHub, or chat.

## Discord Developer Portal

Under OAuth2 → Redirects, add this exact URI:

`https://d3coy-verify.bloxdionewyear.workers.dev/api/auth/callback`

It must exactly match `DISCORD_REDIRECT_URI`.

## Test

- `/` — landing page
- `/api/health` — D1 connection and OAuth configuration status
- `/api/members` — verified directory data
- `/api/auth/login` — starts Discord OAuth

## Important Bloxd limitation

Discord OAuth verifies control of a Discord account only. It does not verify ownership of a Bloxd.io username. This app intentionally does not set `verified = 1` from browser-submitted data. A trusted server-side game identity relay/integration is still required before anyone can be marked verified. Verification-code redemption and Discord role automation are not implemented yet.
