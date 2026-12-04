# Chilly Administration — Cloudflare Worker package

This is a source package for the existing Cloudflare Worker and D1 database.

## Routes

- `/` and `/index.html`: public landing / member portal
- `/verify-dashboard`: member dashboard alias (`/index.html`)
- `/verify.html`: signed-in member verification code page
- `/members.html`: public verified member directory
- `/admins.html` and `/admin-dashboard`: administrator-only dashboard
- `/qotd`: public Question of the Day page
- `/api/qotd`: public GET; administrator-only POST
- `/api/discord/interactions`: signed Discord interactions endpoint
- `/api/admin/*`: server-side administrator checks

The administrator page is protected in the Worker before the static asset is served. Its API endpoints also independently check the signed-in Discord user against the admin ID allowlist.

## Existing resources retained

- Worker: `d3coy-verify`
- D1: `d3coy-verify-db`
- D1 ID: `51b34e6b-dfe4-47c1-b3a0-29c4901a8c6d`
- Built-in admin Discord ID: `1335247328478498916`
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
