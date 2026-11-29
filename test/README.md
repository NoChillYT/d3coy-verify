# D3COY Verify

A Cloudflare Pages + Functions + D1 starter for Discord sign-in and a verified member directory.

## Included
- Dark blue D3COY Verify landing page
- Discord OAuth2 sign-in (`identify` scope)
- Signed, HttpOnly session cookie
- D1 schema for users and one-time verification codes
- Dashboard and public verified-member directory
- Cloudflare Pages Functions API routes

## Deploy
1. Create/use the Cloudflare Pages project `d3coy-verify`, connected to `NoChillYT/d3coy-verify`, production branch `main`.
2. Apply `schema.sql` to the existing D1 database `d3coy-hub-db` (database ID is in `wrangler.toml`).
3. Add these Cloudflare Pages environment variables:
   - `DISCORD_CLIENT_ID`
   - `DISCORD_CLIENT_SECRET`
   - `DISCORD_REDIRECT_URI` = `https://d3coy-verify.pages.dev/api/auth/callback`
   - `SESSION_SECRET` = a long random secret (32+ random bytes)
4. In Discord Developer Portal, add that exact redirect URI to OAuth2 Redirects.
5. Ensure the Pages project is configured to use the D1 binding named `DB` for database `d3coy-hub-db`.
6. Deploy/redeploy.

## Current limitations — read before production
Discord OAuth proves control of a Discord account only. It does **not** prove ownership of a Bloxd.io username. This starter intentionally does not mark anyone verified and has no public endpoint that can set `verified=1`. The in-game verification flow must be connected to a trusted game-side identity source or relay that independently validates the player identity, checks one-time codes, and authenticates requests with a server-only secret. Do not trust a username or chat message submitted only by a browser client.

The schema includes `verification_codes` for that future flow, but code generation/redemption and Discord guild role automation are not implemented yet. Keep bot tokens, client secrets, relay secrets, and session secrets in Cloudflare environment variables — never commit them.
