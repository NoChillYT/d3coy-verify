# D3COY Verify — source bundle

This archive contains the current D3COY Verify Worker and website source, with the dashboard account-loading bug fixed.

## Dashboard bug fixed

`public/dashboard.html` previously destructured the API response into `{ ok, data }` but then tried to read a variable named `d`. That threw a JavaScript error and caused the page to display “Could not load account.” The fixed page consistently reads `data`.

## Current functionality included

- Discord OAuth sign-in (`identify` scope)
- Signed, HttpOnly session cookie
- D1 user upsert after Discord sign-in
- `/api/health`
- `/api/me`
- `/api/members`
- Public landing page, member directory, dashboard
- D1 schema and Wrangler configuration

## Not included / not yet implemented in this source snapshot

- Bloxd in-game challenge creation and trusted confirmation
- Admin verification portal
- Discord slash-command interactions or bot commands
- `/verify.html` and `/admin.html`

Those were discussed as future additions, but they are not in the current GitHub source snapshot. This ZIP does not claim they are deployed.

## Deploy

1. Extract this ZIP.
2. Open the folder in a terminal.
3. Install Wrangler if needed: `npm install --save-dev wrangler`
4. Confirm `wrangler.toml` has the correct D1 database ID and binding.
5. Make sure the existing Worker secrets are configured in Cloudflare:
   - `DISCORD_CLIENT_ID`
   - `DISCORD_CLIENT_SECRET`
   - `DISCORD_REDIRECT_URI`
   - `SESSION_SECRET`
6. Deploy with: `npx wrangler deploy`

Do not put secret values in this folder or commit them to GitHub.

## Verify after deployment

- Open `/api/health` and confirm `ok: true` and `database: "connected"`.
- Sign in through the landing page.
- Confirm the dashboard displays the signed-in Discord name.
- Open `/api/me` while signed in; it should return `authenticated: true`.

Main website: https://d3coy-verify.bloxdionewyear.workers.dev/
