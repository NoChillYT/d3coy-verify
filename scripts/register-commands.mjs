// Register D3COY Verify slash commands with Discord.
// Run locally with DISCORD_APPLICATION_ID, DISCORD_BOT_TOKEN and DISCORD_GUILD_ID set.
// The bot token is used only by this setup script; it is not needed by the Worker at runtime.

const { DISCORD_APPLICATION_ID, DISCORD_BOT_TOKEN, DISCORD_GUILD_ID } = process.env;
if (!DISCORD_APPLICATION_ID || !DISCORD_BOT_TOKEN) {
  console.error("Missing DISCORD_APPLICATION_ID or DISCORD_BOT_TOKEN environment variable.");
  process.exit(1);
}

const commands = [
  {
    name: "verify",
    description: "Create your D3COY Bloxd verification code"
  },
  {
    name: "view",
    description: "Admin: view a member's D3COY verification status",
    options: [{ type: 6, name: "user", description: "Discord member to look up", required: true }]
  },
  {
    name: "verify-add",
    description: "Admin: manually verify a member's Bloxd account",
    options: [
      { type: 6, name: "user", description: "Discord member to verify", required: true },
      { type: 3, name: "bloxd_username", description: "Exact Bloxd username", required: true, max_length: 32 },
      { type: 3, name: "bloxd_player_id", description: "Permanent Bloxd player ID from the world log", required: true, max_length: 128 }
    ]
  },
  {
    name: "verify-remove",
    description: "Admin: remove a member's D3COY verification",
    options: [{ type: 6, name: "user", description: "Discord member to unlink", required: true }]
  }
];

const route = DISCORD_GUILD_ID
  ? `https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}/guilds/${DISCORD_GUILD_ID}/commands`
  : `https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}/commands`;

const response = await fetch(route, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify(commands)
});
const result = await response.json().catch(() => null);
if (!response.ok) {
  console.error("Discord command registration failed:", response.status, result);
  process.exit(1);
}
console.log(`Registered ${Array.isArray(result) ? result.length : commands.length} D3COY slash commands.`);
console.log(DISCORD_GUILD_ID ? "Guild commands are available immediately in that server." : "Global commands may take time to appear.");
