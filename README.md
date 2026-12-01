# D3COY Verify — Combined Website + Discord Bot + Bloxd World Code

This package contains the D3COY Verify Cloudflare Worker website, Discord OAuth login, D1-backed verification/admin APIs, a Discord slash-command interaction handler, a slash-command registration script, and the separate `d3coy_verify_ig.js` Bloxd World Code file.

**Live site:** https://d3coy-verify.bloxdionewyear.workers.dev/

## What's included

- Website: home, member directory, dashboard, verification page, admin portal.
- Discord OAuth: sign in with Discord.
- Cloudflare Worker API and D1 storage.
- Discord bot commands handled directly by the Worker at `POST /api/discord/interactions`:
  - `/verify` — creates a 15-minute code for the person invoking it.
  - `/view user:@member` — admin-only account lookup.
  - `/verify-add user:@member bloxd_username:Name bloxd_player_id:ID` — admin-only manual link.
  - `/verify-remove user:@member` — admin-only unlink.
- `scripts/register-commands.mjs` — registers the slash commands with Discord.
- `d3coy_verify_ig.js` — Bloxd world chat commands and identity logging.

## How the Discord bot works

This is an interactions-based Discord bot. Discord sends signed HTTPS requests to the Cloudflare Worker. The Worker verifies Discord's Ed25519 signature before processing commands. There is no always-on Node process or separate server to host.

The bot token is used only by the local slash-command registration script. **Do not put the bot token in website JavaScript, GitHub, or Worker variables.** The Worker needs the Discord application's public key, not the bot token, for incoming interaction validation.

## Before deploying

1. Back up the D1 database.
2. Extract this ZIP into your project folder.
3. Check whether migration `0001_verification_admin.sql` has already been applied. If it has, do not run it again. It adds `bloxd_player_id` and creates `admin_audit`.
4. If it has not been applied, run it once:

   ```bash
   npx wrangler d1 execute d3coy-verify-db --remote --file=./migrations/0001_verification_admin.sql
   ```

5. Confirm `wrangler.toml` points to the existing `d3coy-verify-db` database and its existing ID. Do not create a new database for this package.

## Configure Worker secrets and variables

Keep the existing OAuth/session secrets already configured for the working website. Required Worker secrets:

- `DISCORD_CLIENT_ID`
- `DISCORD_CLIENT_SECRET`
- `DISCORD_REDIRECT_URI` — `https://d3coy-verify.bloxdionewyear.workers.dev/api/auth/callback`
- `SESSION_SECRET` — long random secret
- `DISCORD_PUBLIC_KEY` — Discord Developer Portal → General Information → Public Key

Optional Worker variable:

- `ADMIN_DISCORD_IDS` — comma-separated Discord user IDs for additional administrators. The existing NoChillYT Discord ID `1335247328478498916` remains a built-in administrator.

Set secrets with Wrangler without placing their values in source files, for example:

```bash
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put DISCORD_CLIENT_ID
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put DISCORD_REDIRECT_URI
npx wrangler secret put SESSION_SECRET
```

For additional admins, add `ADMIN_DISCORD_IDS` as a Worker variable in the Cloudflare dashboard or Wrangler configuration. Never commit secrets.

## Configure the Discord application

In the Discord Developer Portal:

1. Open the application used for D3COY Verify.
2. Under **General Information**, copy the **Public Key** and set it as Worker secret `DISCORD_PUBLIC_KEY`.
3. Under **OAuth2**, ensure the redirect URL exactly matches `DISCORD_REDIRECT_URI`.
4. Under **Interactions Endpoint URL**, enter:

   `https://d3coy-verify.bloxdionewyear.workers.dev/api/discord/interactions`

5. Save. Discord validates the endpoint with a signed PING request.
6. Ensure the application has a bot user and that bot is invited to your Discord server with permission to use application commands. The bot does not need message-content intent or a Gateway connection for these slash commands.

## Register slash commands

Run the included script locally. It needs Node.js 18+ and these environment variables:

- `DISCORD_APPLICATION_ID` — Application ID from Developer Portal.
- `DISCORD_BOT_TOKEN` — bot token; keep it private.
- `DISCORD_GUILD_ID` — your server ID (recommended for instant guild command updates).

PowerShell example:

```powershell
$env:DISCORD_APPLICATION_ID="YOUR_APPLICATION_ID"
$env:DISCORD_BOT_TOKEN="YOUR_BOT_TOKEN"
$env:DISCORD_GUILD_ID="YOUR_SERVER_ID"
node .\scripts\register-commands.mjs
```

If `DISCORD_GUILD_ID` is omitted, the script registers global commands, which can take longer to appear. The script replaces the application's command list with the four D3COY commands defined in the file.

## Deploy the combined site and bot

From the extracted project directory:

```bash
npx wrangler deploy
```

This deploys the Worker and uploads the `public/` assets according to `wrangler.toml`. The slash-command endpoint is part of the same Worker deployment.

After deployment, test:

- `https://d3coy-verify.bloxdionewyear.workers.dev/api/health`
- `https://d3coy-verify.bloxdionewyear.workers.dev/`
- `https://d3coy-verify.bloxdionewyear.workers.dev/dashboard.html`
- `https://d3coy-verify.bloxdionewyear.workers.dev/verify.html`
- `https://d3coy-verify.bloxdionewyear.workers.dev/admin.html`

## Bloxd.io World Code

Open `d3coy_verify_ig.js`, copy its contents into your Bloxd custom world's World Code editor, and save/publish the world. In-game:

1. A member signs in on the website or uses `/verify` in Discord.
2. They receive a code and enter `!d3coy CODE` in the verification world.
3. The script logs the code, Bloxd username, and permanent player ID.
4. An administrator matches that world log entry with the pending code and approves it in `/admin.html` using **Approve code**, or uses `/verify-add` in Discord for a manual admin link.

The World Code API functions `api.getEntityName` and `api.getPlayerDbId` must be confirmed in your current Bloxd editor/API version. Test in a private world first. This package does not claim that Bloxd World Code can call your Worker over HTTP; the staff approval step is the trusted relay.

## Security notes

- Discord interaction requests are checked against the application's Ed25519 public key and stale timestamps are rejected.
- Admin bot commands and website admin APIs use the same Discord ID allowlist.
- Verification codes are single-use and expire after 15 minutes.
- A permanent Bloxd player ID cannot be linked to multiple verified Discord accounts.
- Admin changes are recorded in `admin_audit`.
- Never share or commit Discord client secrets, bot tokens, or `SESSION_SECRET`.

## Important deployment note

This ZIP is source code. It does not deploy itself or change the live Worker until you apply any required migration, configure the Discord application endpoint/secrets, register slash commands, and run `npx wrangler deploy`.
