const APPLICATION_ID = "1536490936010408057";
const BOT_TOKEN = process.env.DISCORD_BOT_TOKEN;
const GUILD_ID = process.env.DISCORD_GUILD_ID;

if (!BOT_TOKEN) {
  console.error("Missing DISCORD_BOT_TOKEN environment variable.");
  process.exit(1);
}

const userOption = {
  name: "user",
  description: "Discord member.",
  type: 6,
  required: true
};

const commands = [
  {
    name: "verify",
    description: "Generate your Bloxd verification code.",
    type: 1
  },
  {
    name: "registered",
    description: "View verified Bloxd members.",
    type: 1
  },
  {
    name: "view",
    description: "View a member's verification.",
    type: 1,
    options: [userOption]
  },
  {
    name: "verify-add",
    description: "Manually verify a member.",
    type: 1,
    options: [
      userOption,
      {
        name: "bloxd_username",
        description: "Their Bloxd username.",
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
    description: "Remove a member's verification.",
    type: 1,
    options: [userOption]
  },
  {
    name: "duty",
    description: "Manage your staff duty session.",
    type: 1,
    options: [{
      name: "action",
      description: "Duty action.",
      type: 3,
      required: true,
      choices: [
        { name: "Start", value: "start" },
        { name: "End", value: "end" },
        { name: "My time", value: "time" },
        { name: "Leaderboard", value: "leaderboard" }
      ]
    }]
  },
  {
    name: "report",
    description: "Submit a report to the staff team.",
    type: 1,
    options: [
      {
        name: "category",
        description: "Report category.",
        type: 3,
        required: true,
        choices: [
          { name: "Player", value: "player" },
          { name: "Staff", value: "staff" },
          { name: "Other", value: "other" }
        ]
      },
      {
        name: "subject",
        description: "Short report title.",
        type: 3,
        required: true
      },
      {
        name: "details",
        description: "Explain what happened.",
        type: 3,
        required: true
      }
    ]
  },
  {
    name: "bug-report",
    description: "Report a bug with the server or website.",
    type: 1,
    options: [
      {
        name: "subject",
        description: "Short bug title.",
        type: 3,
        required: true
      },
      {
        name: "details",
        description: "Describe the bug.",
        type: 3,
        required: true
      }
    ]
  },
  {
    name: "suggestion",
    description: "Submit a server suggestion.",
    type: 1,
    options: [{
      name: "suggestion",
      description: "Your suggestion.",
      type: 3,
      required: true
    }]
  },
  {
    name: "suggestion-manage",
    description: "Accept or deny a suggestion.",
    type: 1,
    options: [
      {
        name: "action",
        description: "Review decision.",
        type: 3,
        required: true,
        choices: [
          { name: "Accept", value: "accept" },
          { name: "Deny", value: "deny" }
        ]
      },
      {
        name: "id",
        description: "Suggestion ID.",
        type: 4,
        required: true
      },
      {
        name: "reason",
        description: "Optional reason.",
        type: 3,
        required: false
      }
    ]
  },
  {
    name: "poll",
    description: "Create a recorded staff poll.",
    type: 1,
    options: [
      {
        name: "question",
        description: "Poll question.",
        type: 3,
        required: true
      },
      {
        name: "options",
        description: "Options separated by |.",
        type: 3,
        required: true
      }
    ]
  },
  {
    name: "giveaway",
    description: "Create a recorded giveaway.",
    type: 1,
    options: [
      {
        name: "prize",
        description: "Giveaway prize.",
        type: 3,
        required: true
      },
      {
        name: "duration",
        description: "Duration in minutes (1–10080).",
        type: 4,
        required: true
      },
      {
        name: "winners",
        description: "Number of winners.",
        type: 4,
        required: false
      }
    ]
  },
  {
    name: "staff-profile",
    description: "View a staff member's recorded profile.",
    type: 1,
    options: [userOption]
  },
  {
    name: "staff-review",
    description: "Submit a staff review.",
    type: 1,
    options: [
      userOption,
      {
        name: "rating",
        description: "Rating from 1 to 5.",
        type: 4,
        required: true,
        choices: [
          { name: "1 - Poor", value: 1 },
          { name: "2 - Below average", value: 2 },
          { name: "3 - Average", value: 3 },
          { name: "4 - Good", value: 4 },
          { name: "5 - Excellent", value: 5 }
        ]
      },
      {
        name: "comments",
        description: "Optional comments.",
        type: 3,
        required: false
      }
    ]
  },
  {
    name: "infraction",
    description: "Issue a staff infraction (admin only).",
    type: 1,
    options: [
      userOption,
      {
        name: "severity",
        description: "Infraction severity.",
        type: 3,
        required: true,
        choices: [
          { name: "Warning", value: "warning" },
          { name: "Minor", value: "minor" },
          { name: "Major", value: "major" },
          { name: "Final", value: "final" }
        ]
      },
      {
        name: "reason",
        description: "Reason for the infraction.",
        type: 3,
        required: true
      }
    ]
  },
  {
    name: "staff-promote",
    description: "Record a staff promotion (admin only).",
    type: 1,
    options: [
      userOption,
      {
        name: "rank",
        description: "New staff rank.",
        type: 3,
        required: true
      },
      {
        name: "reason",
        description: "Reason for promotion.",
        type: 3,
        required: false
      }
    ]
  },
  {
    name: "staff-add",
    description: "Add someone to the staff roster (admin only).",
    type: 1,
    options: [userOption]
  },
  {
    name: "staff-remove",
    description: "Remove someone from the staff roster (admin only).",
    type: 1,
    options: [userOption]
  },
  {
    name: "admin-help",
    description: "Show Chilly Administration commands.",
    type: 1
  }
];

const endpoint = GUILD_ID
  ? `https://discord.com/api/v10/applications/${APPLICATION_ID}/guilds/${GUILD_ID}/commands`
  : `https://discord.com/api/v10/applications/${APPLICATION_ID}/commands`;

console.log(
  GUILD_ID
    ? "Registering guild commands..."
    : "Registering global commands..."
);

const response = await fetch(endpoint, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${BOT_TOKEN}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify(commands)
});

const result = await response.json().catch(() => ({}));

if (!response.ok) {
  console.error("Command registration failed:", result);
  process.exit(1);
}

for (const command of result) {
  console.log(`REGISTERED: /${command.name}`);
}

console.log("Chilly Administration commands registered.");
