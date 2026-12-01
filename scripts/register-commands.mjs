
const APPLICATION_ID = "1536490936010408057";
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID; // Optional: use your server ID for instant testing.

if (!BOT_TOKEN) {
  console.error("Missing DISCORD_BOT_TOKEN environment variable.");
  process.exit(1);
}

const commands = [
  {
    name: "verify",
    description: "Generate your D3COY Bloxd verification code.",
    type: 1
  },
  {
    name: "view",
    description: "View a member's D3COY verification.",
    type: 1,
    options: [
      {
        name: "user",
        description: "Discord member to look up.",
        type: 6,
        required: true
      }
    ]
  },
  {
    name: "verify-add",
    description: "Manually verify a member's Bloxd account.",
    type: 1,
    options: [
      {
        name: "user",
        description: "Discord member to verify.",
        type: 6,
        required: true
      },
      {
        name: "bloxd_username",
        description: "Their exact Bloxd username.",
        type: 3,
        required: true
      },
      {
        name: "bloxd_player_id",
        description: "Their permanent Bloxd player ID.",
        type: 3,
        required: true
      }
    ]
  },
  {
    name: "verify-remove",
    description: "Remove a member's D3COY verification.",
    type: 1,
    options: [
      {
        name: "user",
        description: "Discord member to unverify.",
        type: 6,
        required: true
      }
    ]
  }
];

const endpoint = GUILD_ID
  ? `https://discord.com/api/v10/applications/${APPLICATION_ID}/guilds/${GUILD_ID}/commands`
  : `https://discord.com/api/v10/applications/${APPLICATION_ID}/commands`;

console.log(
  GUILD_ID
    ? "Registering guild commands for instant testing..."
    : "Registering global commands..."
);

for (const command of commands) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: `Bot ${BOT_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(command)
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.error(`FAILED: /${command.name}`, result);
    process.exitCode = 1;
    continue;
  }

  console.log(`REGISTERED: /${result.name} (${result.id})`);
}

if (!process.exitCode) {
  console.log("D3COY Verify slash command registration completed.");
}
