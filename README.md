# Chilly Administration — Cloudflare Worker package

This is a source package for the existing Cloudflare Worker and D1 database.

## Routes

- `/` and `/index.html`: public landing / member portal
- `/verify-dashboard`: member dashboard alias (`/index.html`)
- `/verify.html`: signed-in member verification code page
- `/members.html`: public verified member directory
- `/admins.html` and `/admin-dashboard`: administrator-only dashboard
- `/admin-tools`: administrator-only forms, submissions, webhooks, and embed studio
- `/qotd`: public Question of the Day page
- `/api/qotd`: public GET; administrator-only POST
- `/api/discord/interactions`: signed Discord interactions endpoint
- `/api/admin/*`: server-side administrator checks
- `/api/admin/forms*`: form builder and publishing
- `/api/admin/submissions*`: Discord form submission review
- `/api/admin/webhooks*`: encrypted webhook manager
- `/api/admin/embeds*`: saved embeds and publishing

The administrator pages and APIs are protected by a live Discord guild-member role lookup. The Staff role is the Administrator role; its ID is `1520791006180806807`. No individual Discord ID allowlist is used.

## Existing resources retained

- Worker: `d3coy-verify`
- D1: `d3coy-verify-db`
- D1 ID: `51b34e6b-dfe4-47c1-b3a0-29c4901a8c6d`
- Staff Discord role ID: `1520791006180806807`
- Discord application ID: `1536490936010408057`

## Important: backup first

Before uploading, back up your D1 database and your current GitHub repository. This package uses the same D1 database. Do not delete or recreate it.

## Upload and deploy

1. Extract the ZIP or create/replace the files in your GitHub repository.
2. Keep the folder structure.
3. In Codespaces terminal, run:

   ```bash
   npm install
   npx wrangler d1 migrations apply d3coy-verify-db --remote
   npx wrangler deploy

## New feature setup

Apply migrations before deploying:

```bash
npx wrangler d1 migrations apply d3coy-verify-db --remote
npx wrangler deploy
```

Add the webhook encryption secret once:

```bash
npx wrangler secret put WEBHOOK_ENCRYPTION_KEY
```

Use a long random secret and keep it private. If it is lost, saved webhook URLs cannot be decrypted. Do not commit it to GitHub.

Register the updated slash commands:

```bash
DISCORD_BOT_TOKEN=... DISCORD_CLIENT_ID=1536490936010408057 DISCORD_GUILD_ID=1306711923353452645 npm run register:commands
```

The `/sendmsg` command is administrator-only and defaults to no mention. The `@everyone`, `@here`, role, and user mentions are only enabled when explicitly selected. The Staff role is the sole Administrator role; there is no individual-ID administrator allowlist.

Discord Forms currently support up to five modal questions per form. Choice lists are validated against the submitted text; the Discord modal itself uses text inputs. Forms are published to a channel as a button and submissions are reviewed in `/admin-tools`.
