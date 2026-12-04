
async function sendAdminMessage(interaction, env, actor, isAdmin) {
  if (!isAdmin) {
    return reply("Administrator access required. You must have the Staff role.");
  }

  if (!env.DISCORD_BOT_TOKEN) {
    return reply("The Discord bot token is not configured.");
  }

  const channelId = opt(interaction, "channel");
  const message = clean(opt(interaction, "text"), 1900);
  const ping = clean(opt(interaction, "ping"), 20) || "none";
  const roleId = opt(interaction, "role");
  const userId = opt(interaction, "user");

  if (!/^\d{17,20}$/.test(String(channelId || ""))) {
    return reply("Choose a valid server channel.");
  }

  if (!message) {
    return reply("Enter a message to send.");
  }

  let prefix = "";
  let allowedMentions = {
    parse: [],
    roles: [],
    users: [],
    replied_user: false
  };

  if (ping === "everyone") {
    prefix = "@everyone ";
    allowedMentions.parse = ["everyone"];
  } else if (ping === "here") {
    prefix = "@here ";
    allowedMentions.parse = ["everyone"];
  } else if (ping === "role") {
    if (!/^\d{17,20}$/.test(String(roleId || ""))) {
      return reply("Select a valid role for the role ping.");
    }

    prefix = `<@&${roleId}> `;
    allowedMentions.roles = [roleId];
  } else if (ping === "user") {
    if (!/^\d{17,20}$/.test(String(userId || ""))) {
      return reply("Select a valid member for the user ping.");
    }

    prefix = `<@${userId}> `;
    allowedMentions.users = [userId];
  } else if (ping !== "none") {
    return reply("Choose a valid ping option.");
  }

  try {
    const response = await fetch(
      `https://discord.com/api/v10/channels/${channelId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${env.DISCORD_BOT_TOKEN}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          content: prefix + message,
          allowed_mentions: allowedMentions
        })
      }
    );

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      console.error("Admin sendmsg failed:", response.status, result);

      if (response.status === 403) {
        return reply("The bot cannot send messages in that channel. Check its permissions.");
      }

      if (response.status === 404) {
        return reply("That channel could not be found.");
      }

      return reply("Discord rejected the message. Check the bot's channel permissions and try again.");
    }

    await audit(
      env,
      actor.id,
      "admin_send_message",
      null,
      {
        channelId,
        messageId: result.id || null,
        ping
      }
    );

    return reply("Your message was successfully sent.");
  } catch (error) {
    console.error("Admin sendmsg error:", error);
    return reply("An error occurred while sending the message.");
  }
}
