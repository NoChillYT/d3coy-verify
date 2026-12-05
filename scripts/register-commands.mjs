const token = process.env.DISCORD_BOT_TOKEN;
const appId = process.env.DISCORD_CLIENT_ID || "1536490936010408057";
const guildId = process.env.DISCORD_GUILD_ID;

if (!token) {
  console.error("Missing DISCORD_BOT_TOKEN environment variable.");
  process.exit(1);
}

const str = (name, description, required = false) => ({
  type: 3, name, description, required
});
const user = (name, description) => ({
  type: 6, name, description, required: true
});
const integer = (name, description, required = true, min_value, max_value) => ({
  type: 4, name, description, required,
  ...(min_value !== undefined ? { min_value } : {}),
  ...(max_value !== undefined ? { max_value } : {})
});
const commands = [
  { name:"verify", description:"Generate your Bloxd verification code.", type:1 },
  { name:"sendmsg", description:"Send a message to a server channel (administrator only).", type:1, options:[
    {type:7,name:"channel",description:"Channel to send the message in.",required:true,channel_types:[0,5]},
    str("text","Message content",true),
    {type:3,name:"ping",description:"Optional mention behavior.",required:false,choices:[
      {name:"No ping",value:"none"},{name:"@everyone",value:"everyone"},
      {name:"@here",value:"here"},{name:"Specific role",value:"role"},
      {name:"Specific user",value:"user"}
    ]},
    {type:9,name:"target",description:"Role or user to mention when selected.",required:false}
  ]},
  { name:"registered", description:"View the verified member list (staff only).", type:1 },
  { name:"view", description:"Look up a member (admin only).", type:1, options:[user("user","Member to look up")] },
  { name:"verify-add", description:"Manually verify a member (admin only).", type:1, options:[
    user("user","Member to verify"), str("bloxd_username","Bloxd username",true), str("bloxd_player_id","Permanent Bloxd player ID",true)
  ]},
  { name:"verify-remove", description:"Remove a member's verification (admin only).", type:1, options:[user("user","Member to unverify")] },
  { name:"qotd", description:"View or set the Question of the Day.", type:1, options:[
    {type:1,name:"view",description:"View the current Question of the Day."},
    {type:1,name:"set",description:"Set a new Question of the Day (admin only).",options:[
      str("question","Question to publish",true),str("answer","Optional answer",false)
    ]}
  ]},
  { name:"admin-dashboard", description:"Open the administrator dashboard (admin only).", type:1 },
  { name:"admin-help", description:"Show Chilly Administration command help.", type:1 },
  { name:"duty", description:"Manage your staff duty session.", type:1, options:[
    {type:1,name:"start",description:"Start your duty session."},
    {type:1,name:"end",description:"End your duty session."},
    {type:1,name:"time",description:"View your recorded duty time."},
    {type:1,name:"leaderboard",description:"View the staff duty leaderboard."}
  ]},
  { name:"report", description:"Submit a community report.", type:1, options:[
    str("subject","Report subject",true),str("details","Report details",true),str("category","Report category",false)
  ]},
  { name:"bug-report", description:"Submit a bug report.", type:1, options:[
    str("subject","Bug summary",true),str("details","Steps and details",true)
  ]},
  { name:"suggestion", description:"Submit a server suggestion.", type:1, options:[
    str("suggestion","Your suggestion",true)
  ]},
  { name:"suggestion-manage", description:"Accept or deny a suggestion (admin only).", type:1, options:[
    integer("id","Suggestion reference number"),str("action","accept or deny",true),str("reason","Review reason",false)
  ]},
  { name:"staff-profile", description:"View a staff member's profile.", type:1, options:[
    user("user","Staff member")
  ]},
  { name:"staff-review", description:"Submit a staff review.", type:1, options:[
    user("user","Staff member"),integer("rating","Rating from 1 to 5",true,1,5),str("comments","Review comments",false)
  ]},
  { name:"infraction", description:"Issue a staff infraction (admin only).", type:1, options:[
    user("user","Staff member"),str("reason","Reason",true),str("severity","Severity",true)
  ]},
  { name:"staff-promote", description:"Record a staff promotion (admin only).", type:1, options:[
    user("user","Staff member"),str("rank","New rank",true),str("reason","Reason",false)
  ]},
  { name:"staff-add", description:"Add a member to the staff roster (admin only).", type:1, options:[
    user("user","Member to add")
  ]},
  { name:"staff-remove", description:"Remove a member from the staff roster (admin only).", type:1, options:[
    user("user","Member to remove")
  ]},
  { name:"poll", description:"Record a staff poll.", type:1, options:[
    str("question","Poll question",true),str("options","Options separated with |",true)
  ]},
  { name:"giveaway", description:"Record a staff giveaway.", type:1, options:[
    str("prize","Giveaway prize",true),integer("duration","Duration in minutes",true,1,10080),integer("winners","Number of winners",false,1,20)
  ]}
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
console.log(`Registered ${body.length} Chilly Administration commands.`);
