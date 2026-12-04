
const token = process.env.DISCORD_BOT_TOKEN;
const appId = process.env.DISCORD_CLIENT_ID || "1536490936010408057";
const guildId = process.env.DISCORD_GUILD_ID;

if (!token) {
  console.error("Missing DISCORD_BOT_TOKEN environment variable.");
  process.exit(1);
}

const str = (name, description, required = false) => ({
  type: 3,
  name,
  description,
  required
});

const user = (name, description) => ({
  type: 6,
  name,
  description,
  required: true
});

const role = (name, description, required = false) => ({
  type: 8,
  name,
  description,
  required
});

const channel = (name, description, required = false) => ({
  type: 7,
  name,
  description,
  required,
  channel_types: [0, 5, announcementChannelType()]
});

// Discord channel type 5 is an announcement channel.
function announcementChannelType() {
  return 5;
}

const integer = (
  name,
  description,
  required = true,
  min_value,
  max_value
) => ({
  type: 4,
  name,
  description,
  required,
  ...(min_value !== undefined ? { min_value } : {}),
  ...(max_value !== undefined ? { max_value } : {})
});

const commands = [
  {
    name: "verify",
    description: "Generate your Bloxd verification code.",
    type: 1
  },
  {
    name: "registered",
    description: "View the verified member list (staff only).",
    type: 1
  },
  {
    name: "view",
    description: "Look up a member (admin only).",
    type: 1,
    options: [user("user", "Member to look up")]
  },
  {
    name: "verify-add",
    description: "Manually verify a member (admin only).",
    type: 1,
    options: [
      user("user", "Member to verify"),
      str("bloxd_username", "Bloxd username", true),
      str("bloxd_player_id", "Permanent Bloxd player ID", true)
    ]
  },
  {
    name: "verify-remove",
    description: "Remove a member's verification (admin only).",
    type: 1,
    options: [user("user", "Member to unverify")]
  },
  {
    name: "qotd",
    description: "View or set the Question of the Day.",
    type: 1,
    options: [
      {
        type: 1,
        name: "view",
        description: "View the current Question of the Day."
      },
      {
        type: 1,
        name: "set",
        description: "Set a new Question of the Day (admin only).",
        options: [
          str("question", "Question to publish", true),
          str("answer", "Optional answer", false)
        ]
      }
    ]
  },
  {
    name: "admin-dashboard",
    description: "Open the administrator dashboard (admin only).",
    type: 1
  },
  {
    name: "admin-help",
    description: "Show Chilly Administration command help.",
    type: 1
  },
  {
    name: "duty",
    description: "Manage your staff duty session.",
    type: 1,
    options: [
      {
        type: 1,
        name: "start",
        description: "Start your duty session."
      },
      {
        type: 1,
        name: "end",
        description: "End your duty session."
      },
      {
        type: 1,
        name: "time",
        description: "View your recorded duty time."
      },
      {
        type: 1,
        name: "leaderboard",
        description: "View the staff duty leaderboard."
      }
    ]
  },
  {
    name: "report",
    description: "Submit a community report.",
    type: 1,
    options: [
      str("subject", "Report subject", true),
      str("details", "Report details", true),
      str("category", "Report category", false)
    ]
  },
  {
    name: "bug-report",
    description: "Submit a bug report.",
    type: 1,
    options: [
      str("subject", "Bug summary", true),
      str("details", "Steps and details", true)
    ]
  },
  {
    name: "suggestion",
    description: "Submit a server suggestion.",
    type: 1,
    options: [
      str("suggestion", "Your suggestion", true)
    ]
  },
  {
    name: "suggestion-manage",
    description: "Accept or deny a suggestion (admin only).",
    type: 1,
    options: [
      integer("id", "Suggestion reference number"),
      {
        ...str("action", "Choose accept or deny", true),
        choices: [
          { name: "Accept", value: "accept" },
          { name: "Deny", value: "deny" }
        ]
      },
      str("reason", "Review reason", false)
    ]
  },
  {
    name: "staff-profile",
    description: "View a staff member's profile.",
    type: 1,
    options: [
      user("user", "Staff member")
    ]
  },
  {
    name: "staff-review",
    description: "Submit a staff review.",
    type: 1,
    options: [
      user("user", "Staff member"),
      integer("rating", "Rating from 1 to 5", true, 1, 5),
      str("comments", "Review comments", false)
    ]
  },
  {
    name: "infraction",
    description: "Issue a staff infraction (admin only).",
    type: 1,
    options: [
      user("user", "Staff member"),
      str("reason", "Reason", true),
      {
        ...str("severity", "Severity", true),
        choices: [
          { name: "Warning", value: "warning" },
          { name: "Minor", value: "minor" },
          { name: "Major", value: "major" },
          { name: "Final", value: "final" }
        ]
      }
    ]
  },
  {
    name: "staff-promote",
    description: "Record a staff promotion (admin only).",
    type: 1,
    options: [
      user("user", "Staff member"),
      str("rank", "New rank", true),
      str("reason", "Reason", false)
    ]
  },
  {
    name: "staff-add",
    description: "Add a member to the staff roster (admin only).",
    type: 1,
    options: [
      user("user", "Member to add")
    ]
  },
  {
    name: "staff-remove",
    description: "Remove a member from the staff roster (admin only).",
    type: 1,
    options: [
      user("user", "Member to remove")
    ]
  },
  {
    name: "poll",
    description: "Record a staff poll.",
    type: 1,
    options: [
      str("question", "Poll question", true),
      str("options", "Options separated with |", true)
    ]
  },
  {
    name: "giveaway",
    description: "Record a staff giveaway.",
    type: 1,
    options: [
      str("prize", "Giveaway prize", true),
      integer("duration", "Duration in minutes", true, 1, 10080),
      integer("winners", "Number of winners", false, 1, 20)
    ]
  },

  // ----------------------------------------------------------
  // ADMINISTRATOR MESSAGE SENDER
  // ----------------------------------------------------------

  {
    name: "sendmsg",
    description: "Send a message to a server channel (admin only).",
    type: 1,
    options: [
      channel("channel", "Channel to send the message to", true),
      str("text", "Message content", true),
      {
        ...str("ping", "Who should be mentioned?", false),
        choices: [
          { name: "No ping", value: "none" },
          { name: "@everyone", value: "everyone" },
          { name: "@here", value: "here" },
          { name: "Role", value: "role" },
          { name: "User", value: "user" }
        ]
      },
      role("role", "Role to mention (for role ping)", false),
      {
        ...user("user", "Member to mention (for user ping)"),
        required: false
      }
    ]
  }
];

const endpoint = guildId
  ? `https://discord.com/api/v10/applications/${appId}/guilds/${guildId}/commands`
  : `https://discord.com/api/v10/applications/${appId}/commands`;

const response = await fetch(endpoint, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${token}`,
    "Content-Type": "application/json"
  },
  body: JSON.stringify(commands)
});

const body = await response.json();

if (!response.ok) {
  console.error("Discord command registration failed:", body);
  process.exit(1);
}

console.log(
  `Registered ${body.length} Chilly Administration commands.`
);
