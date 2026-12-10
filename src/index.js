import { handleAdministrationCommand } from "./administration.js";
import { handleFeatureApi, handleFeatureInteraction } from "./features.js";

const SESSION_COOKIE = "chilly_session";
const STATE_COOKIE = "chilly_oauth_state";
const SESSION_TTL = 7 * 24 * 60 * 60;
const STAFF_ROLE_ID = "1520791006180806807";
const ADMIN_ROLE_ID = STAFF_ROLE_ID;
const SITE_URL = "https://d3coy-verify.bloxdionewyear.workers.dev/";

// -----------------------------------------------------------------------------
// HELPERS
// -----------------------------------------------------------------------------

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...headers
    }
  });
}

function cookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const item = raw.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  if (!item) return null;
  try {
    return decodeURIComponent(item.slice(name.length + 1));
  } catch {
    return null;
  }
}

function setCookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function base64url(bytes) {
  let s = "";
  for (const b of bytes) {
    s += String.fromCharCode(b);
  }
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64url(value) {
  const s = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(s + "=".repeat((4 - s.length % 4) % 4));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  return base64url(
    new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))
    )
  );
}

async function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function getSession(request, env) {
  const raw = cookie(request, SESSION_COOKIE);
  if (!raw || !env.SESSION_SECRET) return null;

  const dot = raw.lastIndexOf(".");
  if (dot < 1) return null;

  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);

  if (!await safeEqual(await sign(payload, env.SESSION_SECRET), sig)) {
    return null;
  }

  try {
    const session = JSON.parse(decodeBase64url(payload));
    if (
      !session.discordId ||
      !Number.isFinite(session.iat) ||
      Date.now() - session.iat > SESSION_TTL * 1000 ||
      session.iat > Date.now() + 60000
    ) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

async function hasAdminRole(discordId, env, suppliedRoles = null) {
  if (!discordId || !ADMIN_ROLE_ID) return false;

  if (Array.isArray(suppliedRoles)) {
    return suppliedRoles.includes(ADMIN_ROLE_ID);
  }

  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_GUILD_ID) {
    console.error("Admin role check failed: missing bot token or guild ID.");
    return false;
  }

  try {
    const response = await fetch(
      `https://discord.com/api/v10/guilds/${env.DISCORD_GUILD_ID}/members/${discordId}`,
      { headers: { Authorization: `Bot ${env.DISCORD_BOT_TOKEN}` } }
    );

    if (!response.ok) {
      console.error("Discord member role lookup failed:", response.status);
      return false;
    }

    const member = await response.json();
    return Array.isArray(member.roles) && member.roles.includes(ADMIN_ROLE_ID);
  } catch (error) {
    console.error("Admin role lookup error:", error);
    return false;
  }
}

async function currentUser(request, env) {
  const session = await getSession(request, env);

  if (!session) {
    return { response: json({ error: "Sign-in required" }, 401) };
  }

  const user = await env.DB.prepare(`
    SELECT discord_id, username, global_name, avatar, verified,
      bloxd_username, bloxd_player_id, created_at, updated_at
    FROM users
    WHERE discord_id = ?
  `).bind(session.discordId).first();

  if (!user) {
    return { response: json({ error: "Account not found" }, 401) };
  }

  const isAdmin = await hasAdminRole(user.discord_id, env);
  return { user, isAdmin };
}

async function requireAdmin(request, env) {
  const auth = await currentUser(request, env);
  if (auth.response) return auth;

  if (!auth.isAdmin) {
    return {
      response: json({
        error: "Administrator access required. You must have the Staff role."
      }, 403)
    };
  }

  return auth;
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function clean(value, max = 200) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(
    crypto.getRandomValues(new Uint8Array(8)),
    b => alphabet[b % alphabet.length]
  ).join("");
}

// -----------------------------------------------------------------------------
// DISCORD OAUTH
// -----------------------------------------------------------------------------

async function login(request, env) {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_REDIRECT_URI || !env.SESSION_SECRET) {
    return new Response("OAuth configuration incomplete.", { status: 503 });
  }

  const state = crypto.randomUUID();
  const url = new URL("https://discord.com/oauth2/authorize");

  url.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
  url.searchParams.set("redirect_uri", env.DISCORD_REDIRECT_URI);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "identify");
  url.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": setCookie(
        STATE_COOKIE,
        state + "." + await sign(state, env.SESSION_SECRET),
        600
      )
    }
  });
}

async function oauthCallback(request, env) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const saved = cookie(request, STATE_COOKIE) || "";
  const dot = saved.lastIndexOf(".");

  if (
    !code || !state || dot < 1 ||
    saved.slice(0, dot) !== state ||
    !await safeEqual(await sign(state, env.SESSION_SECRET), saved.slice(dot + 1))
  ) {
    return Response.redirect(new URL("/", request.url), 302);
  }

  const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.DISCORD_CLIENT_ID,
      client_secret: env.DISCORD_CLIENT_SECRET,
      grant_type: "authorization_code",
      code,
      redirect_uri: env.DISCORD_REDIRECT_URI
    })
  });

  if (!tokenRes.ok) {
    return new Response("Discord OAuth token exchange failed.", { status: 502 });
  }

  const token = await tokenRes.json();

  const userRes = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: "Bearer " + token.access_token }
  });

  if (!userRes.ok) {
    return new Response("Discord user lookup failed.", { status: 502 });
  }

  const user = await userRes.json();

  await env.DB.prepare(`
    INSERT INTO users (id, discord_id, username, global_name, avatar)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET
      username=excluded.username,
      global_name=excluded.global_name,
      avatar=excluded.avatar,
      updated_at=CURRENT_TIMESTAMP
  `).bind(
    crypto.randomUUID(),
    user.id,
    user.username,
    user.global_name || null,
    user.avatar || null
  ).run();

  const payload = base64url(
    new TextEncoder().encode(
      JSON.stringify({
        discordId: user.id,
        iat: Date.now()
      })
    )
  );

  const headers = new Headers({
    Location: new URL("/index.html", request.url).toString(),
    "Cache-Control": "no-store"
  });

  headers.append(
    "Set-Cookie",
    setCookie(
      SESSION_COOKIE,
      payload + "." + await sign(payload, env.SESSION_SECRET),
      SESSION_TTL
    )
  );

  headers.append(
    "Set-Cookie",
    setCookie(STATE_COOKIE, "", 0)
  );

  return new Response(null, {
    status: 302,
    headers
  });
}

// -----------------------------------------------------------------------------
// VERIFICATION
// -----------------------------------------------------------------------------

async function startVerification(request, env) {
  const auth = await currentUser(request, env);

  if (auth.response) return auth.response;

  if (auth.user.verified) {
    return json({
      error: "This account is already verified."
    }, 409);
  }

  const now = Math.floor(Date.now() / 1000);

  await env.DB.prepare(
    "UPDATE verification_codes SET used=1 WHERE discord_id=? AND used=0"
  ).bind(auth.user.discord_id).run();

  let code = makeCode();

  for (let i = 0; i < 5; i++) {
    try {
      await env.DB.prepare(`
        INSERT INTO verification_codes
          (code, discord_id, bloxd_username, expires_at, used)
        VALUES (?, ?, '', ?, 0)
      `).bind(
        code,
        auth.user.discord_id,
        now + 900
      ).run();

      return json({
        ok: true,
        code,
        expiresAt: now + 900,
        worldCommand: "!d3coy " + code
      });

    } catch (e) {
      if (i === 4) throw e;
      code = makeCode();
    }
  }
}

async function adminTestCode(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const now = Math.floor(Date.now() / 1000);
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  // Do not invalidate the administrator's other verification codes.
  for (let attempt = 0; attempt < 5; attempt++) {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const code = Array.from(
      bytes,
      b => alphabet[b % alphabet.length]
    ).join("");

    try {
      await env.DB.prepare(`
        INSERT INTO verification_codes
          (code, discord_id, bloxd_username, expires_at, used)
        VALUES (?, ?, '', ?, 0)
      `).bind(
        code,
        auth.user.discord_id,
        now + 900
      ).run();

      return json({
        ok: true,
        code,
        expiresIn: "15 minutes",
        command: "!d3coy " + code
      });

    } catch (error) {
      if (attempt === 4) throw error;
    }
  }

  return json({
    error: "Could not generate test code."
  }, 500);
}

async function sendVerificationDM(discordId, env) {
  if (!env.DISCORD_BOT_TOKEN) return false;

  try {
    const channelRes = await fetch(
      "https://discord.com/api/v10/users/@me/channels",
      {
        method: "POST",
        headers: {
          Authorization: "Bot " + env.DISCORD_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          recipient_id: discordId
        })
      }
    );

    if (!channelRes.ok) return false;

    const channel = await channelRes.json();

    const msg = await fetch(
      `https://discord.com/api/v10/channels/${channel.id}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: "Bot " + env.DISCORD_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          content: "Your Bloxd account has been verified through Chilly Administration."
        })
      }
    );

    return msg.ok;

  } catch (e) {
    console.error("Verification DM failed", e);
    return false;
  }
}

// -----------------------------------------------------------------------------
// ADMIN VERIFICATION MANAGEMENT
// -----------------------------------------------------------------------------

async function adminPending(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const now = Math.floor(Date.now() / 1000);

  const { results = [] } = await env.DB.prepare(`
    SELECT c.code, c.discord_id, c.expires_at, c.created_at,
      u.username AS discord_username, u.global_name
    FROM verification_codes c
    LEFT JOIN users u ON u.discord_id = c.discord_id
    WHERE c.used=0 AND c.expires_at>?
    ORDER BY c.created_at
    LIMIT 100
  `).bind(now).all();

  return json({ pending: results });
}

async function adminVerify(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);
  const code = clean(body?.code, 16).toUpperCase();
  const username = clean(body?.bloxd_username, 32);
  const playerId = clean(body?.bloxd_player_id, 128);

  if (
    !/^[A-HJ-NP-Z2-9]{8}$/.test(code) ||
    !username ||
    !playerId
  ) {
    return json({
      error: "Enter a valid code, Bloxd username, and permanent player ID."
    }, 400);
  }

  const now = Math.floor(Date.now() / 1000);

  const challenge = await env.DB.prepare(`
    SELECT discord_id
    FROM verification_codes
    WHERE code=? AND used=0 AND expires_at>?
  `).bind(code, now).first();

  if (!challenge) {
    return json({
      error: "Code invalid, expired, or already used."
    }, 404);
  }

  const duplicate = await env.DB.prepare(`
    SELECT discord_id
    FROM users
    WHERE bloxd_player_id=? AND discord_id<>? AND verified=1
  `).bind(
    playerId,
    challenge.discord_id
  ).first();

  if (duplicate) {
    return json({
      error: "That Bloxd player ID is already linked."
    }, 409);
  }

  const consumed = await env.DB.prepare(`
    UPDATE verification_codes
    SET used=1, bloxd_username=?
    WHERE code=? AND used=0 AND expires_at>?
  `).bind(
    username,
    code,
    now
  ).run();

  if (consumed.meta?.changes !== 1) {
    return json({
      error: "Code was just used or expired."
    }, 409);
  }

  await env.DB.prepare(`
    UPDATE users
    SET verified=1,
      bloxd_username=?,
      bloxd_player_id=?,
      updated_at=CURRENT_TIMESTAMP
    WHERE discord_id=?
  `).bind(
    username,
    playerId,
    challenge.discord_id
  ).run();

  await env.DB.prepare(`
    INSERT INTO admin_audit
      (actor_discord_id, target_discord_id, action, details)
    VALUES (?, ?, ?, ?)
  `).bind(
    auth.user.discord_id,
    challenge.discord_id,
    "verify_code",
    JSON.stringify({ username, playerId })
  ).run();

  await sendVerificationDM(challenge.discord_id, env);

  return json({
    ok: true,
    message: "Account verified and linked."
  });
}

async function adminManualAdd(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);
  const id = clean(body?.discord_id, 32);
  const username = clean(body?.bloxd_username, 32);
  const playerId = clean(body?.bloxd_player_id, 128);

  if (
    !/^\d{17,20}$/.test(id) ||
    !username ||
    !playerId
  ) {
    return json({
      error: "Provide Discord ID, Bloxd username, and player ID."
    }, 400);
  }

  const exists = await env.DB.prepare(
    "SELECT discord_id FROM users WHERE discord_id=?"
  ).bind(id).first();

  if (!exists) {
    return json({
      error: "That user must sign in once first."
    }, 404);
  }

  const duplicate = await env.DB.prepare(`
    SELECT discord_id
    FROM users
    WHERE bloxd_player_id=? AND discord_id<>? AND verified=1
  `).bind(playerId, id).first();

  if (duplicate) {
    return json({
      error: "That Bloxd player ID is already linked."
    }, 409);
  }

  await env.DB.prepare(`
    UPDATE users
    SET verified=1,
      bloxd_username=?,
      bloxd_player_id=?,
      updated_at=CURRENT_TIMESTAMP
    WHERE discord_id=?
  `).bind(username, playerId, id).run();

  await env.DB.prepare(`
    INSERT INTO admin_audit
      (actor_discord_id, target_discord_id, action, details)
    VALUES (?, ?, ?, ?)
  `).bind(
    auth.user.discord_id,
    id,
    "manual_add",
    JSON.stringify({ username, playerId })
  ).run();

  await sendVerificationDM(id, env);

  return json({
    ok: true,
    message: "User manually verified."
  });
}
async function adminRemove(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);
  const id = clean(body?.discord_id, 32);

  if (!/^\d{17,20}$/.test(id)) {
    return json({
      error: "Enter a valid Discord ID."
    }, 400);
  }

  await env.DB.prepare(`
    UPDATE users
    SET verified=0,
      bloxd_username=NULL,
      bloxd_player_id=NULL,
      updated_at=CURRENT_TIMESTAMP
    WHERE discord_id=?
  `).bind(id).run();

  await env.DB.prepare(`
    INSERT INTO admin_audit
      (actor_discord_id, target_discord_id, action, details)
    VALUES (?, ?, ?, ?)
  `).bind(
    auth.user.discord_id,
    id,
    "unverify",
    "{}"
  ).run();

  return json({
    ok: true,
    message: "Verification removed."
  });
}

async function adminView(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const id = clean(
    new URL(request.url).searchParams.get("discord_id"),
    32
  );

  if (!/^\d{17,20}$/.test(id)) {
    return json({
      error: "Provide a valid Discord ID."
    }, 400);
  }

  const user = await env.DB.prepare(`
    SELECT discord_id, username, global_name, verified,
      bloxd_username, bloxd_player_id, created_at, updated_at
    FROM users
    WHERE discord_id=?
  `).bind(id).first();

  return user
    ? json({ user })
    : json({ error: "User not found." }, 404);
}

// -----------------------------------------------------------------------------
// QUESTION OF THE DAY
// -----------------------------------------------------------------------------

async function qotdGet(env) {
  const row = await env.DB.prepare(`
    SELECT question, answer, created_by, created_at
    FROM qotd
    WHERE active=1
    ORDER BY id DESC
    LIMIT 1
  `).first();

  return row || null;
}

async function qotdApi(request, env) {
  if (request.method === "GET") {
    return json({ qotd: await qotdGet(env) });
  }

  if (request.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);
  const question = clean(body?.question, 500);
  const answer = clean(body?.answer, 500);

  if (!question) {
    return json({
      error: "Question is required."
    }, 400);
  }

  await env.DB.prepare(
    "UPDATE qotd SET active=0 WHERE active=1"
  ).run();

  await env.DB.prepare(`
    INSERT INTO qotd (question, answer, created_by, active)
    VALUES (?, ?, ?, 1)
  `).bind(
    question,
    answer || null,
    auth.user.discord_id
  ).run();

  return json({
    ok: true,
    qotd: await qotdGet(env)
  });
}

// -----------------------------------------------------------------------------
// DISCORD INTERACTION SIGNATURE VERIFICATION
// -----------------------------------------------------------------------------

function hexBytes(hex) {
  if (!/^[0-9a-f]{64}$/i.test(hex || "")) return null;

  return new Uint8Array(
    hex.match(/.{2}/g).map(x => parseInt(x, 16))
  );
}

async function verifyDiscordRequest(request, env, raw) {
  const keyBytes = hexBytes(env.DISCORD_PUBLIC_KEY);

  const signature =
    request.headers.get("x-signature-ed25519") || "";

  const timestamp =
    request.headers.get("x-signature-timestamp") || "";

  if (
    !keyBytes ||
    !/^[0-9a-f]{128}$/i.test(signature) ||
    !/^\d{1,20}$/.test(timestamp)
  ) {
    return false;
  }

  if (
    Math.abs(Date.now() - Number(timestamp) * 1000) > 300000
  ) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "Ed25519" },
      false,
      ["verify"]
    );

    const sig = new Uint8Array(
      signature.match(/.{2}/g).map(x => parseInt(x, 16))
    );

    return crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      sig,
      new TextEncoder().encode(timestamp + raw)
    );

  } catch (e) {
    console.error(
      "Discord signature verification failed",
      e
    );
    return false;
  }
}

function discordReply(content, ephemeral = true) {
  return json({
    type: 4,
    data: {
      content: String(content).slice(0, 1900),
      ...(ephemeral ? { flags: 64 } : {})
    }
  });
}

function commandOptions(interaction) {
  const options = interaction.data?.options || [];
  const subcommand = options.find(x => x.type === 1 || x.type === 2);
  return subcommand?.options || options;
}

function subcommandName(interaction) {
  return (interaction.data?.options || [])
    .find(x => x.type === 1 || x.type === 2)?.name || null;
}

function opt(interaction, name) {
  return commandOptions(interaction).find(x => x.name === name)?.value;
}

// -----------------------------------------------------------------------------
// DISCORD VERIFICATION COMMAND
// -----------------------------------------------------------------------------

async function botVerify(user, env) {
  await env.DB.prepare(`
    INSERT INTO users
      (id, discord_id, username, global_name, avatar)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET
      username=excluded.username,
      global_name=excluded.global_name,
      avatar=excluded.avatar,
      updated_at=CURRENT_TIMESTAMP
  `).bind(
    crypto.randomUUID(),
    user.id,
    user.username,
    user.global_name || null,
    user.avatar || null
  ).run();

  const existing = await env.DB.prepare(`
    SELECT verified, bloxd_username
    FROM users
    WHERE discord_id=?
  `).bind(user.id).first();

  if (existing?.verified) {
    return `Already verified${existing.bloxd_username
      ? " as **" + existing.bloxd_username + "**"
      : ""}.`;
  }

  const now = Math.floor(Date.now() / 1000);

  await env.DB.prepare(`
    UPDATE verification_codes
    SET used=1
    WHERE discord_id=? AND used=0
  `).bind(user.id).run();

  let code = makeCode();

  for (let i = 0; i < 5; i++) {
    try {
      await env.DB.prepare(`
        INSERT INTO verification_codes
          (code, discord_id, bloxd_username, expires_at, used)
        VALUES (?, ?, '', ?, 0)
      `).bind(
        code,
        user.id,
        now + 900
      ).run();

      return (
        `**Your verification code: \`${code}\`**\n` +
        `Enter \`!d3coy ${code}\` in the verification world. ` +
        `It expires in 15 minutes.\n${SITE_URL}`
      );

    } catch (e) {
      if (i === 4) throw e;
      code = makeCode();
    }
  }

  return "Could not create a code. Try again.";
}
async function discordInteraction(request, env) {
  if (!env.DISCORD_PUBLIC_KEY) {
    return json({
      error: "Discord interactions are not configured."
    }, 503);
  }

  const raw = await request.text();

  if (!await verifyDiscordRequest(request, env, raw)) {
    return json({
      error: "Invalid Discord signature."
    }, 401);
  }

  let interaction;

  try {
    interaction = JSON.parse(raw);
  } catch {
    return json({
      error: "Invalid JSON."
    }, 400);
  }

  if (interaction.type === 1) {
    return json({ type: 1 });
  }

  if (interaction.type === 3 || interaction.type === 5) {
    return json(await handleFeatureInteraction(interaction, env));
  }

  if (interaction.type !== 2) {
    return discordReply("Unsupported interaction.");
  }

  const command = interaction.data?.name;
  const actor = interaction.member?.user || interaction.user;

  if (!actor?.id) {
    return discordReply("Could not identify your Discord account.");
  }

  // Discord supplies member roles on guild interactions.
  const memberRoles = Array.isArray(interaction.member?.roles)
    ? interaction.member.roles
    : [];

  // This is the ONLY administrator role check.
  const admin = await hasAdminRole(
    actor.id,
    env,
    memberRoles
  );

  // The Staff role and Administrator role are the same role.
  const staff = admin || memberRoles.includes(STAFF_ROLE_ID);

  if (command === "sendmsg") {
    return json(await handleFeatureInteraction(interaction, env));
  }

  // /verify is available to ordinary members.
  if (command === "verify") {
    return discordReply(await botVerify(actor, env));
  }

  // ---------------------------------------------------------------------------
  // /qotd
  // ---------------------------------------------------------------------------

  if (command === "qotd") {
    const sub = subcommandName(interaction);

    if (sub === "set") {
      if (!admin) {
        return discordReply(
          "Administrator access required. You must have the Staff role."
        );
      }

      const question = clean(
        opt(interaction, "question"),
        500
      );

      const answer = clean(
        opt(interaction, "answer"),
        500
      );

      if (!question) {
        return discordReply("Enter a question.");
      }

      await env.DB.prepare(
        "UPDATE qotd SET active=0 WHERE active=1"
      ).run();

      await env.DB.prepare(`
        INSERT INTO qotd (question, answer, created_by, active)
        VALUES (?, ?, ?, 1)
      `).bind(
        question,
        answer || null,
        actor.id
      ).run();

      return discordReply(
        "Question of the Day updated."
      );
    }

    const q = await qotdGet(env);

    return discordReply(
      q
        ? `**Question of the Day**\n${q.question}${
            q.answer ? "\n\nAnswer: " + q.answer : ""
          }`
        : "No Question of the Day has been set yet.",
      false
    );
  }

  // ---------------------------------------------------------------------------
  // /registered
  // ---------------------------------------------------------------------------

  if (command === "registered") {
    if (!staff) {
      return discordReply("Staff access required.");
    }

    const { results = [] } = await env.DB.prepare(`
      SELECT username, global_name, bloxd_username
      FROM users
      WHERE verified=1
      ORDER BY username COLLATE NOCASE
      LIMIT 40
    `).all();

    return discordReply(
      results.length
        ? "**Verified Members**\n" +
          results.map((u, i) =>
            `${i + 1}. ${u.global_name || u.username} — ${
              u.bloxd_username || "No Bloxd name"
            }`
          ).join("\n")
        : "No verified members."
    );
  }

  // ---------------------------------------------------------------------------
  // /view, /verify-add, /verify-remove
  // ---------------------------------------------------------------------------

  if (
    ["view", "verify-add", "verify-remove"].includes(command)
  ) {
    if (!admin) {
      return discordReply(
        "Administrator access required. You must have the Staff role."
      );
    }

    const target = opt(interaction, "user");

    if (!/^\d{17,20}$/.test(String(target || ""))) {
      return discordReply("Choose a valid Discord member.");
    }

    if (command === "view") {
      const u = await env.DB.prepare(`
        SELECT discord_id, username, global_name, verified,
          bloxd_username, bloxd_player_id
        FROM users
        WHERE discord_id=?
      `).bind(target).first();

      return discordReply(
        u
          ? `**Member lookup**\n<@${target}>\n` +
            `Status: ${u.verified ? "Verified" : "Not verified"}\n` +
            `Bloxd: ${u.bloxd_username || "Not linked"}\n` +
            `Player ID: ${u.bloxd_player_id || "Not recorded"}`
          : "Member must sign in to the website once first."
      );
    }

    if (command === "verify-add") {
      const username = clean(
        opt(interaction, "bloxd_username"),
        32
      );

      const playerId = clean(
        opt(interaction, "bloxd_player_id"),
        128
      );

      const exists = await env.DB.prepare(
        "SELECT discord_id FROM users WHERE discord_id=?"
      ).bind(target).first();

      if (!exists || !username || !playerId) {
        return discordReply(
          "Member must sign in first; provide both Bloxd fields."
        );
      }

      const duplicate = await env.DB.prepare(`
        SELECT discord_id
        FROM users
        WHERE bloxd_player_id=? AND discord_id<>? AND verified=1
      `).bind(playerId, target).first();

      if (duplicate) {
        return discordReply(
          "That Bloxd player ID is already linked."
        );
      }

      await env.DB.prepare(`
        UPDATE users
        SET verified=1,
          bloxd_username=?,
          bloxd_player_id=?,
          updated_at=CURRENT_TIMESTAMP
        WHERE discord_id=?
      `).bind(
        username,
        playerId,
        target
      ).run();

      await sendVerificationDM(target, env);

      return discordReply(
        `Verified <@${target}> as **${username}**.`
      );
    }

    await env.DB.prepare(`
      UPDATE users
      SET verified=0,
        bloxd_username=NULL,
        bloxd_player_id=NULL,
        updated_at=CURRENT_TIMESTAMP
      WHERE discord_id=?
    `).bind(target).run();

    return discordReply(
      `Removed verification from <@${target}>.`
    );
  }

  // ---------------------------------------------------------------------------
  // STAFF / ADMINISTRATION COMMANDS
  // ---------------------------------------------------------------------------

  const staffCommands = [
    "duty",
    "report",
    "bug-report",
    "suggestion",
    "suggestion-manage",
    "poll",
    "giveaway",
    "staff-profile",
    "staff-review",
    "infraction",
    "staff-promote",
    "staff-add",
    "staff-remove",
    "admin-help",
    "admin-dashboard"
  ];

  if (staffCommands.includes(command)) {
    if (!staff) {
      return discordReply("Staff access required.");
    }

    const result = await handleAdministrationCommand(
      interaction,
      env,
      {
        actor,
        isAdmin: admin,
        isStaff: staff
      }
    );

    return json(result);
  }

  return discordReply(
    "Unknown Chilly Administration command."
  );
}

// -----------------------------------------------------------------------------
// GITHUB ACTIONS — REFRESH BOT
// -----------------------------------------------------------------------------

async function adminRefreshBot(request, env) {
  // Only a signed-in member with the Staff/Administrator role can trigger this.
  const auth = await requireAdmin(request, env);
  if (auth.response) return auth.response;

  // Same-origin protection for browser requests.
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return json({ error: "Invalid request origin." }, 403);
  }

  if (!env.GITHUB_ACTIONS_TOKEN) {
    console.error("Refresh Bot failed: GITHUB_ACTIONS_TOKEN is missing.");
    return json({
      error: "GitHub Actions is not configured. Contact an administrator."
    }, 503);
  }

  const githubUrl =
    "https://api.github.com/repos/NoChillYT/d3coy-verify/actions/workflows/refresh-bot.yml/dispatches";

  try {
    const response = await fetch(githubUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.GITHUB_ACTIONS_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "D3COY-Verify-Worker",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ ref: "main" })
    });

    // GitHub returns HTTP 204 when workflow_dispatch is accepted.
    if (response.status !== 204) {
      const details = await response.text();

      console.error(
        "GitHub workflow dispatch failed:",
        response.status,
        details.slice(0, 1000)
      );

      return json({
        error: "GitHub could not start the Refresh Bot workflow.",
        githubStatus: response.status
      }, 502);
    }

    console.log(
      "Refresh Bot workflow queued by administrator:",
      auth.user.discord_id
    );

    return json({
      ok: true,
      message: "Refresh Bot deployment successfully queued."
    }, 202);

  } catch (error) {
    console.error("Refresh Bot request failed:", error);

    return json({
      error: "Unable to contact GitHub Actions."
    }, 502);
  }
}

// -----------------------------------------------------------------------------
// API ROUTES
// -----------------------------------------------------------------------------
async function api(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;

  if (path === "/api/admin/refresh-bot") {
    if (request.method !== "POST") {
      return json({ error: "Method not allowed." }, 405, {
        Allow: "POST"
      });
    }

    return adminRefreshBot(request, env);
  }

  if (
    path === "/api/discord/interactions" &&
    request.method === "POST"
  ) {
    return discordInteraction(request, env);
  }

  if (
    path === "/api/health" &&
    request.method === "GET"
  ) {
    try {
      await env.DB.prepare("SELECT 1").first();

      return json({
        ok: true,
        database: "connected"
      });

    } catch {
      return json({
        ok: false,
        database: "unavailable"
      }, 503);
    }
  }

  if (
    path === "/api/auth/login" &&
    request.method === "GET"
  ) {
    return login(request, env);
  }

  if (
    path === "/api/auth/callback" &&
    request.method === "GET"
  ) {
    return oauthCallback(request, env);
  }

  if (
    path === "/api/auth/logout" &&
    request.method === "GET"
  ) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: "/",
        "Set-Cookie": setCookie(SESSION_COOKIE, "", 0)
      }
    });
  }

  if (
    path === "/api/me" &&
    request.method === "GET"
  ) {
    const a = await currentUser(request, env);

    return a.response || json({
      authenticated: true,
      user: a.user,
      isAdmin: a.isAdmin
    });
  }

  if (
    path === "/api/members" &&
    request.method === "GET"
  ) {
    const { results = [] } = await env.DB.prepare(`
      SELECT username, global_name, bloxd_username, updated_at
      FROM users
      WHERE verified=1
      ORDER BY username COLLATE NOCASE
      LIMIT 200
    `).all();

    return json({ members: results });
  }

  if (
    path === "/api/verification/start" &&
    request.method === "POST"
  ) {
    return startVerification(request, env);
  }

  if (
    path === "/api/admin/test-code" &&
    request.method === "POST"
  ) {
    return adminTestCode(request, env);
  }

  if (
    path === "/api/admin/pending" &&
    request.method === "GET"
  ) {
    return adminPending(request, env);
  }

  if (
    path === "/api/admin/verify" &&
    request.method === "POST"
  ) {
    return adminVerify(request, env);
  }

  if (
    path === "/api/admin/manual-add" &&
    request.method === "POST"
  ) {
    return adminManualAdd(request, env);
  }

  if (
    path === "/api/admin/remove" &&
    request.method === "POST"
  ) {
    return adminRemove(request, env);
  }

  if (
    path === "/api/admin/view" &&
    request.method === "GET"
  ) {
    return adminView(request, env);
  }

  if (path.startsWith("/api/admin/forms") ||
      path.startsWith("/api/admin/submissions") ||
      path.startsWith("/api/admin/webhooks") ||
      path.startsWith("/api/admin/embeds")) {
    return handleFeatureApi(request, env, () => requireAdmin(request, env));
  }

  if (path === "/api/qotd") {
    return qotdApi(request, env);
  }

  if (
    path === "/api/admin/summary" &&
    request.method === "GET"
  ) {
    const a = await requireAdmin(request, env);

    if (a.response) return a.response;

    const [
      users,
      pending,
      reports,
      staff
    ] = await Promise.all([
      env.DB.prepare(
        "SELECT COUNT(*) AS n FROM users WHERE verified=1"
      ).first(),

      env.DB.prepare(`
        SELECT COUNT(*) AS n
        FROM verification_codes
        WHERE used=0 AND expires_at>?
      `).bind(Math.floor(Date.now() / 1000)).first(),

      env.DB.prepare(`
        SELECT COUNT(*) AS n
        FROM administration_reports
        WHERE status='open'
      `).first(),

      env.DB.prepare(`
        SELECT COUNT(*) AS n
        FROM staff
        WHERE active=1
      `).first()
    ]);

    return json({
      verified: users?.n || 0,
      pending: pending?.n || 0,
      openReports: reports?.n || 0,
      staff: staff?.n || 0
    });
  }

  if (
    path === "/api/admin/reports" &&
    request.method === "GET"
  ) {
    const a = await requireAdmin(request, env);

    if (a.response) return a.response;

    const { results = [] } = await env.DB.prepare(`
      SELECT *
      FROM administration_reports
      ORDER BY id DESC
      LIMIT 100
    `).all();

    return json({ reports: results });
  }

  return json({
    error: "Not found"
  }, 404);
}

// -----------------------------------------------------------------------------
// WORKER ENTRY POINT
// -----------------------------------------------------------------------------

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      if (path.startsWith("/api/")) {
        return await api(request, env);
      }

      if (path === "/admin-tools" || path === "/admin-tools.html") {
  const auth = await requireAdmin(request, env);

  if (auth.response) {
    // Not signed in: send the user to Discord OAuth.
    if (auth.response.status === 401) {
      return Response.redirect(
        new URL("/api/auth/login", request.url),
        302
      );
    }

    // Signed in, but missing the Staff role.
    if (auth.response.status === 403) {
      return new Response(
        `<!doctype html>
        <html lang="en">
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1">
          <title>Access Denied · Chilly Administration</title>
          <link rel="stylesheet" href="/style.css">
        </head>
        <body>
          <main class="shell">
            <section class="hero">
              <div class="eyebrow">CHILLY ADMINISTRATION</div>
              <h1>Access <span>Denied.</span></h1>
              <section class="panel">
                <h2>Administrator access required</h2>
                <p>
                  You must have the Staff role in the Discord server
                  to access Admin Tools.
                </p>
                <a class="button primary" href="/admin-dashboard">
                  Return to Dashboard
                </a>
                <a class="button secondary" href="/api/auth/logout">
                  Sign Out
                </a>
              </section>
            </section>
          </main>
        </body>
        </html>`,
        {
          status: 403,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      );
    }

    return auth.response;
  }

  // Authorized: serve the existing Admin Tools page.
  return env.ASSETS.fetch(
    new Request(
      new URL("/admin-tools.html", request.url),
      request
    )
  );
}

      if (
  path === "/admin-dashboard" ||
  path === "/admins.html" ||
  path === "/admin.html"
) {
  const auth = await requireAdmin(request, env);

  if (auth.response) {
    if (auth.response.status === 401) {
      return Response.redirect(
        new URL("/api/auth/login", request.url),
        302
      );
    }

    if (auth.response.status === 403) {
      return new Response(
        "Access denied. Your Discord account does not have the required Staff role.",
        {
          status: 403,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      );
    }

    return auth.response;
  }

  return env.ASSETS.fetch(
    new Request(
      new URL("/admins.html", request.url),
      request
    )
  );
}

      if (
        path === "/verify-dashboard" ||
        path === "/dashboard.html"
      ) {
        return Response.redirect(
          new URL("/index.html", request.url),
          302
        );
      }

      if (path === "/qotd") {
        const q = await qotdGet(env);

        return new Response(`
          <!doctype html>
          <html>
          <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width">
            <title>Question of the Day</title>
            <link rel="stylesheet" href="/style.css">
          </head>
          <body>
            <main class="shell">
              <nav>
                <a class="brand" href="/">
                  CHILLY <b>ADMINISTRATION</b>
                </a>
                <a href="/">Home</a>
              </nav>
              <section class="hero">
                <div class="eyebrow">
                  DAILY COMMUNITY QUESTION
                </div>
                <h1>
                  Question of<br>
                  <span>the Day.</span>
                </h1>
                <section class="panel">
                  <h2>
                    ${
                      q
                        ? escapeHtml(q.question)
                        : "No question has been posted yet."
                    }
                  </h2>
                  ${
                    q?.answer
                      ? `<p>Answer: ${escapeHtml(q.answer)}</p>`
                      : ""
                  }
                </section>
              </section>
            </main>
          </body>
          </html>
        `, {
          headers: {
            "content-type": "text/html;charset=utf-8",
            "cache-control": "no-store"
          }
        });
      }

      if (path === "/") {
        return Response.redirect(
          new URL("/index.html", request.url),
          302
        );
      }

      if (!env.ASSETS) {
        return new Response("Assets binding missing.", {
          status: 500
        });
      }

      return env.ASSETS.fetch(request);

    } catch (error) {
      console.error("Chilly Worker error", error);

      return json({
        error: "Internal server error"
      }, 500);
    }
  }
};

// -----------------------------------------------------------------------------
// HTML ESCAPING
// -----------------------------------------------------------------------------

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}
