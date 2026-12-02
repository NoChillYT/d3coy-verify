const STAFF_ROLE_ID = "1520791006180806807";
const DEFAULT_ADMIN_IDS = ["1335247328478498916"];

function reply(content, ephemeral = true) {
  return {
    type: 4,
    data: {
      content: String(content).slice(0, 1900),
      ...(ephemeral ? { flags: 64 } : {})
    }
  };
}

function getOption(interaction, name) {
  return (interaction.data?.options || [])
    .find(option => option.name === name)?.value;
}

function clean(value, max = 500) {
  return typeof value === "string"
    ? value.trim().slice(0, max)
    : "";
}

function getPermissions(interaction, env) {
  const actor = interaction.member?.user || interaction.user;
  const roles = interaction.member?.roles || [];

  const configuredAdmins = (env.ADMIN_DISCORD_IDS || "")
    .split(",")
    .map(value => value.trim())
    .filter(Boolean);

  const admins = new Set([
    ...DEFAULT_ADMIN_IDS,
    ...configuredAdmins
  ]);

  const isAdmin = Boolean(
    actor?.id && admins.has(actor.id)
  );

  const isStaff = isAdmin || roles.includes(STAFF_ROLE_ID);

  return {
    actor,
    isAdmin,
    isStaff
  };
}

async function audit(env, actor, action, target = null, details = {}) {
  await env.DB.prepare(`
    INSERT INTO administration_audit
      (actor_discord_id, action, target_discord_id, details)
    VALUES (?, ?, ?, ?)
  `).bind(
    actor,
    action,
    target,
    JSON.stringify(details)
  ).run();
}

async function staffCheck(env, discordId) {
  const result = await env.DB.prepare(`
    SELECT discord_id, active
    FROM staff
    WHERE discord_id = ?
  `).bind(discordId).first();

  return Boolean(result && result.active === 1);
}

async function commandDuty(interaction, env, actor) {
  const action = clean(getOption(interaction, "action"), 20);
  const now = Math.floor(Date.now() / 1000);

  if (action === "start") {
    const active = await env.DB.prepare(`
      SELECT id
      FROM staff_duty
      WHERE discord_id = ? AND status = 'active'
      LIMIT 1
    `).bind(actor.id).first();

    if (active) {
      return reply("You are already on duty.");
    }

    await env.DB.prepare(`
      INSERT INTO staff_duty (discord_id, started_at, status)
      VALUES (?, ?, 'active')
    `).bind(actor.id, now).run();

    await audit(env, actor.id, "duty_start");

    return reply("Your staff duty session has started.");
  }

  if (action === "end") {
    const active = await env.DB.prepare(`
      SELECT id, started_at
      FROM staff_duty
      WHERE discord_id = ? AND status = 'active'
      ORDER BY started_at DESC
      LIMIT 1
    `).bind(actor.id).first();

    if (!active) {
      return reply("You do not have an active duty session.");
    }

    const duration = Math.max(0, now - active.started_at);

    await env.DB.prepare(`
      UPDATE staff_duty
      SET ended_at = ?,
          duration_seconds = ?,
          status = 'ended'
      WHERE id = ?
    `).bind(now, duration, active.id).run();

    await audit(env, actor.id, "duty_end", null, {
      duration_seconds: duration
    });

    const minutes = Math.floor(duration / 60);

    return reply(
      `Your duty session ended. Recorded time: **${minutes} minutes**.`
    );
  }

  if (action === "time") {
    const result = await env.DB.prepare(`
      SELECT COALESCE(SUM(
        CASE
          WHEN status = 'active' THEN ? - started_at
          ELSE duration_seconds
        END
      ), 0) AS total
      FROM staff_duty
      WHERE discord_id = ?
    `).bind(now, actor.id).first();

    const minutes = Math.floor((result?.total || 0) / 60);

    return reply(`Your recorded staff duty time is **${minutes} minutes**.`);
  }

  if (action === "leaderboard") {
    const { results = [] } = await env.DB.prepare(`
      SELECT discord_id,
        SUM(
          CASE
            WHEN status = 'active' THEN ? - started_at
            ELSE duration_seconds
          END
        ) AS total
      FROM staff_duty
      GROUP BY discord_id
      ORDER BY total DESC
      LIMIT 10
    `).bind(now).all();

    if (!results.length) {
      return reply("No duty time has been recorded yet.");
    }

    return reply(
      "**Staff Duty Leaderboard**\n" +
      results.map((row, index) =>
        `${index + 1}. <@${row.discord_id}> — ${Math.floor((row.total || 0) / 60)} minutes`
      ).join("\n")
    );
  }

  return reply("Choose `start`, `end`, `time`, or `leaderboard`.");
}

async function submitReport(interaction, env, actor) {
  const category = clean(getOption(interaction, "category"), 40) || "general";
  const subject = clean(getOption(interaction, "subject"), 120);
  const details = clean(getOption(interaction, "details"), 1500);

  if (!subject || !details) {
    return reply("A subject and details are required.");
  }

  const result = await env.DB.prepare(`
    INSERT INTO administration_reports
      (reporter_discord_id, category, subject, details)
    VALUES (?, ?, ?, ?)
  `).bind(actor.id, category, subject, details).run();

  await audit(env, actor.id, "report_submit", null, {
    report_id: result.meta?.last_row_id,
    category
  });

  return reply(`Your report was submitted. Reference: **#${result.meta?.last_row_id}**`);
}

async function submitSuggestion(interaction, env, actor) {
  const suggestion = clean(getOption(interaction, "suggestion"), 1500);

  if (!suggestion) {
    return reply("Please provide a suggestion.");
  }

  const result = await env.DB.prepare(`
    INSERT INTO administration_suggestions
      (author_discord_id, suggestion)
    VALUES (?, ?)
  `).bind(actor.id, suggestion).run();

  await audit(env, actor.id, "suggestion_submit", null, {
    suggestion_id: result.meta?.last_row_id
  });

  return reply(`Your suggestion was submitted. Reference: **#${result.meta?.last_row_id}**`);
}

async function manageSuggestions(interaction, env, actor) {
  const action = clean(getOption(interaction, "action"), 20);
  const id = Number(getOption(interaction, "id"));
  const reason = clean(getOption(interaction, "reason"), 500);

  if (!Number.isInteger(id) || id < 1) {
    return reply("Provide a valid suggestion ID.");
  }

  if (!["accept", "deny"].includes(action)) {
    return reply("Choose `accept` or `deny`.");
  }

  const status = action === "accept" ? "accepted" : "denied";

  const result = await env.DB.prepare(`
    UPDATE administration_suggestions
    SET status = ?,
        reviewed_by = ?,
        review_reason = ?,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = ? AND status = 'pending'
  `).bind(status, actor.id, reason, id).run();

  if (!result.meta?.changes) {
    return reply("That suggestion was not found or has already been reviewed.");
  }

  await audit(env, actor.id, "suggestion_" + status, null, {
    suggestion_id: id,
    reason
  });

  return reply(`Suggestion #${id} was ${status}.`);
}

async function createPoll(interaction, env, actor) {
  const question = clean(getOption(interaction, "question"), 200);
  const rawOptions = clean(getOption(interaction, "options"), 800);

  const options = rawOptions
    .split("|")
    .map(value => value.trim())
    .filter(Boolean)
    .slice(0, 10);

  if (!question || options.length < 2) {
    return reply("Provide a question and at least two options separated by `|`.");
  }

  const result = await env.DB.prepare(`
    INSERT INTO administration_polls
      (created_by, question, options_json)
    VALUES (?, ?, ?)
  `).bind(
    actor.id,
    question,
    JSON.stringify(options)
  ).run();

  await audit(env, actor.id, "poll_create", null, {
    poll_id: result.meta?.last_row_id
  });

  return reply(
    `**Poll #${result.meta?.last_row_id}**\n${question}\n\n` +
    options.map((value, index) => `${index + 1}. ${value}`).join("\n") +
    "\n\nThis poll is recorded in Chilly Administration."
  );
}

async function createGiveaway(interaction, env, actor) {
  const prize = clean(getOption(interaction, "prize"), 150);
  const duration = Number(getOption(interaction, "duration"));
  const winners = Number(getOption(interaction, "winners") || 1);

  if (
    !prize ||
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 10080 ||
    !Number.isInteger(winners) ||
    winners < 1 ||
    winners > 20
  ) {
    return reply("Provide a prize, a duration from 1–10080 minutes, and 1–20 winners.");
  }

  const endsAt = Math.floor(Date.now() / 1000) + duration * 60;

  const result = await env.DB.prepare(`
    INSERT INTO administration_giveaways
      (created_by, prize, winners, ends_at)
    VALUES (?, ?, ?, ?)
  `).bind(actor.id, prize, winners, endsAt).run();

  await audit(env, actor.id, "giveaway_create", null, {
    giveaway_id: result.meta?.last_row_id,
    prize,
    ends_at: endsAt
  });

  return reply(
    `Giveaway **#${result.meta?.last_row_id}** created for **${prize}**.\n` +
    `It ends <t:${endsAt}:R>. Winner count: ${winners}.\n` +
    "Note: this records the giveaway; automatic entrant collection and winner drawing are not enabled by this command."
  );
}

async function staffProfile(interaction, env) {
  const target = clean(getOption(interaction, "user"), 32);

  if (!/^\d{17,20}$/.test(target)) {
    return reply("Provide a valid Discord user.");
  }

  const [duty, infractions, promotions, reviews] = await Promise.all([
    env.DB.prepare(`
      SELECT COUNT(*) AS sessions,
        COALESCE(SUM(duration_seconds), 0) AS seconds
      FROM staff_duty
      WHERE discord_id = ? AND status = 'ended'
    `).bind(target).first(),

    env.DB.prepare(`
      SELECT COUNT(*) AS count
      FROM staff_infractions
      WHERE staff_discord_id = ? AND voided = 0
    `).bind(target).first(),

    env.DB.prepare(`
      SELECT new_rank, reason, created_at
      FROM staff_promotions
      WHERE staff_discord_id = ?
      ORDER BY id DESC
      LIMIT 3
    `).bind(target).all(),

    env.DB.prepare(`
      SELECT AVG(rating) AS average, COUNT(*) AS count
      FROM staff_reviews
      WHERE staff_discord_id = ?
    `).bind(target).first()
  ]);

  const promotionLines = (promotions.results || []).map(row =>
    `• ${row.new_rank} — ${row.reason || "No reason recorded"}`
  );

  return reply(
    `**Staff Profile: <@${target}>**\n` +
    `Duty sessions: ${duty?.sessions || 0}\n` +
    `Completed duty time: ${Math.floor((duty?.seconds || 0) / 60)} minutes\n` +
    `Active infractions: ${infractions?.count || 0}\n` +
    `Review average: ${reviews?.average ? Number(reviews.average).toFixed(2) : "N/A"} (${reviews?.count || 0} reviews)\n` +
    `Recent promotions:\n${promotionLines.join("\n") || "• None recorded"}`
  );
}

async function issueInfraction(interaction, env, actor) {
  const target = clean(getOption(interaction, "user"), 32);
  const severity = clean(getOption(interaction, "severity"), 20) || "warning";
  const reason = clean(getOption(interaction, "reason"), 800);

  if (!/^\d{17,20}$/.test(target) || !reason) {
    return reply("Provide a valid staff member and infraction reason.");
  }

  if (!["warning", "minor", "major", "final"].includes(severity)) {
    return reply("Severity must be warning, minor, major, or final.");
  }

  const result = await env.DB.prepare(`
    INSERT INTO staff_infractions
      (staff_discord_id, issued_by, reason, severity)
    VALUES (?, ?, ?, ?)
  `).bind(target, actor.id, reason, severity).run();

  await audit(env, actor.id, "infraction_issue", target, {
    infraction_id: result.meta?.last_row_id,
    severity,
    reason
  });

  return reply(`Infraction #${result.meta?.last_row_id} issued to <@${target}>.`);
}

async function promoteStaff(interaction, env, actor) {
  const target = clean(getOption(interaction, "user"), 32);
  const rank = clean(getOption(interaction, "rank"), 80);
  const reason = clean(getOption(interaction, "reason"), 500);

  if (!/^\d{17,20}$/.test(target) || !rank) {
    return reply("Provide a valid Discord user and new rank.");
  }

  await env.DB.prepare(`
    INSERT INTO staff_promotions
      (staff_discord_id, promoted_by, new_rank, reason)
    VALUES (?, ?, ?, ?)
  `).bind(target, actor.id, rank, reason).run();

  await audit(env, actor.id, "staff_promote", target, {
    rank,
    reason
  });

  return reply(`<@${target}> has been recorded as **${rank}**.`);
}

async function submitReview(interaction, env, actor) {
  const target = clean(getOption(interaction, "user"), 32);
  const rating = Number(getOption(interaction, "rating"));
  const comments = clean(getOption(interaction, "comments"), 800);

  if (
    !/^\d{17,20}$/.test(target) ||
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return reply("Provide a valid staff member and a rating from 1 to 5.");
  }

  await env.DB.prepare(`
    INSERT INTO staff_reviews
      (staff_discord_id, reviewer_discord_id, rating, comments)
    VALUES (?, ?, ?, ?)
  `).bind(target, actor.id, rating, comments).run();

  await audit(env, actor.id, "staff_review", target, {
    rating
  });

  return reply(`Your ${rating}/5 staff review was recorded.`);
}

export async function handleAdministrationCommand(interaction, env) {
  const command = interaction.data?.name;
  const { actor, isAdmin, isStaff } = getPermissions(interaction, env);

  if (!actor?.id) {
    return reply("Could not identify your Discord account.");
  }

  const publicCommands = new Set([
    "bug-report",
    "report",
    "suggestion"
  ]);

  if (!publicCommands.has(command) && !isStaff) {
    return reply("You need the Chilly staff role to use this command.");
  }

  if (command === "bug-report" || command === "report") {
    return submitReport(interaction, env, actor);
  }

  if (command === "suggestion") {
    return submitSuggestion(interaction, env, actor);
  }

  if (command === "duty") {
    return commandDuty(interaction, env, actor);
  }

  if (command === "suggestion-manage") {
    if (!isStaff) return reply("Staff access required.");
    return manageSuggestions(interaction, env, actor);
  }

  if (command === "poll") {
    if (!isStaff) return reply("Staff access required.");
    return createPoll(interaction, env, actor);
  }

  if (command === "giveaway") {
    if (!isStaff) return reply("Staff access required.");
    return createGiveaway(interaction, env, actor);
  }

  if (command === "staff-profile") {
    return staffProfile(interaction, env);
  }

  if (command === "staff-review") {
    return submitReview(interaction, env, actor);
  }

  if (command === "infraction") {
    if (!isAdmin) return reply("Administrator access required.");
    return issueInfraction(interaction, env, actor);
  }

  if (command === "staff-promote") {
    if (!isAdmin) return reply("Administrator access required.");
    return promoteStaff(interaction, env, actor);
  }

  if (command === "staff-add") {
    if (!isAdmin) return reply("Administrator access required.");

    const target = clean(getOption(interaction, "user"), 32);

    if (!/^\d{17,20}$/.test(target)) {
      return reply("Provide a valid Discord user.");
    }

    await env.DB.prepare(`
      INSERT INTO staff (discord_id, added_by, active)
      VALUES (?, ?, 1)
      ON CONFLICT(discord_id) DO UPDATE SET
        added_by = excluded.added_by,
        active = 1
    `).bind(target, actor.id).run();

    await audit(env, actor.id, "staff_add", target);

    return reply(`<@${target}> was added to the staff roster.`);
  }

  if (command === "staff-remove") {
    if (!isAdmin) return reply("Administrator access required.");

    const target = clean(getOption(interaction, "user"), 32);

    if (!/^\d{17,20}$/.test(target)) {
      return reply("Provide a valid Discord user.");
    }

    await env.DB.prepare(`
      UPDATE staff
      SET active = 0
      WHERE discord_id = ?
    `).bind(target).run();

    await audit(env, actor.id, "staff_remove", target);

    return reply(`<@${target}> was removed from the staff roster.`);
  }

  if (command === "admin-help") {
    return reply(
      "**Chilly Administration Commands**\n" +
      "Staff: `/duty`, `/staff-profile`, `/staff-review`, `/poll`, `/giveaway`, `/suggestion-manage`\n" +
      "Public: `/report`, `/bug-report`, `/suggestion`\n" +
      "Admin: `/staff-add`, `/staff-remove`, `/infraction`, `/staff-promote`"
    );
  }

  return reply("That Chilly Administration command is not implemented.");
}
