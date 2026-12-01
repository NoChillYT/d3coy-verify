
const SESSION_COOKIE = "d3coy_session";
const STATE_COOKIE = "d3coy_oauth_state";
const SESSION_TTL = 7 * 24 * 60 * 60;
const STATE_TTL = 10 * 60;
const SITE_URL = "https://d3coy-verify.bloxdionewyear.workers.dev/";

const DEFAULT_ADMIN_IDS = ["1335247328478498916"];
const STAFF_ROLE_ID = "1520791006180806807";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

function cookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  const item = raw.split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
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

function clearCookie(name) {
  return setCookie(name, "", 0);
}

function redirect(path, request, headers = {}) {
  const h = new Headers({
    Location: new URL(path, request.url).toString(),
    "Cache-Control": "no-store"
  });

  for (const [k, v] of Object.entries(headers)) h.append(k, v);

  return new Response(null, { status: 302, headers: h });
}

function base64url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);

  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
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
      await crypto.subtle.sign(
        "HMAC",
        key,
        new TextEncoder().encode(value)
      )
    )
  );
}

async function verifySignature(value, signature, secret) {
  const expected = await sign(value, secret);

  if (expected.length !== signature.length) return false;

  let diff = 0;

  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }

  return diff === 0;
}

function missingEnv(env, names) {
  return names.filter(n => !env[n]);
}

async function getSession(request, env) {
  if (!env.SESSION_SECRET) return null;

  const raw = cookie(request, SESSION_COOKIE);
  if (!raw) return null;

  const dot = raw.lastIndexOf(".");
  if (dot <= 0) return null;

  const payload = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);

  if (!await verifySignature(payload, sig, env.SESSION_SECRET)) {
    return null;
  }

  try {
    const s = JSON.parse(decodeBase64url(payload));

    if (
      !s.discordId ||
      !Number.isFinite(s.iat) ||
      Date.now() - s.iat > SESSION_TTL * 1000 ||
      s.iat > Date.now() + 60000
    ) {
      return null;
    }

    return s;
  } catch {
    return null;
  }
}

async function requireUser(request, env) {
  const session = await getSession(request, env);

  if (!session) {
    return { response: json({ error: "Sign-in required" }, 401) };
  }

  const user = await env.DB.prepare(`
    SELECT discord_id, username, global_name, avatar, verified,
           bloxd_username, bloxd_player_id, created_at
    FROM users
    WHERE discord_id = ?
  `).bind(session.discordId).first();

  if (!user) {
    return { response: json({ error: "Account not found" }, 401) };
  }

  return { session, user };
}

function adminIds(env) {
  const configured = (env.ADMIN_DISCORD_IDS || "")
    .split(",")
    .map(x => x.trim())
    .filter(Boolean);

  return new Set([...DEFAULT_ADMIN_IDS, ...configured]);
}

async function requireAdmin(request, env) {
  const auth = await requireUser(request, env);

  if (auth.response) return auth;

  if (!adminIds(env).has(auth.user.discord_id)) {
    return {
      response: json({ error: "Administrator access required" }, 403)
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

function cleanString(value, max = 80) {
  return typeof value === "string"
    ? value.trim().slice(0, max)
    : "";
}

function makeCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));

  return Array.from(bytes, b => alphabet[b % alphabet.length]).join("");
}

/* =========================================
   DISCORD VERIFICATION DM
========================================= */

async function sendVerificationDM(discordId, env) {
  if (!env.DISCORD_BOT_TOKEN) {
    console.error("DISCORD_BOT_TOKEN is not configured.");
    return false;
  }

  try {
    const channelResponse = await fetch(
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

    if (!channelResponse.ok) {
      console.error(
        "Discord DM channel creation failed:",
        channelResponse.status,
        await channelResponse.text()
      );
      return false;
    }

    const channel = await channelResponse.json();

    const messageResponse = await fetch(
      `https://discord.com/api/v10/channels/${channel.id}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: "Bot " + env.DISCORD_BOT_TOKEN,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          content: "You were verified with D3COY Verify!"
        })
      }
    );

    if (!messageResponse.ok) {
      console.error(
        "Discord verification DM failed:",
        messageResponse.status,
        await messageResponse.text()
      );
      return false;
    }

    return true;
  } catch (error) {
    console.error("Discord verification DM error:", error);
    return false;
  }
}

/* =========================================
   DISCORD OAUTH LOGIN
========================================= */

async function login(request, env) {
  const missing = missingEnv(env, [
    "DISCORD_CLIENT_ID",
    "DISCORD_REDIRECT_URI",
    "SESSION_SECRET"
  ]);

  if (missing.length) {
    return new Response(
      "Server setup incomplete: " + missing.join(", "),
      { status: 503 }
    );
  }

  const state = crypto.randomUUID();
  const sig = await sign(state, env.SESSION_SECRET);

  const u = new URL("https://discord.com/oauth2/authorize");

  u.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
  u.searchParams.set("redirect_uri", env.DISCORD_REDIRECT_URI);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "identify");
  u.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: u.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": setCookie(
        STATE_COOKIE,
        state + "." + sig,
        STATE_TTL
      )
    }
  });
}

async function oauthCallback(request, env) {
  const missing = missingEnv(env, [
    "DISCORD_CLIENT_ID",
    "DISCORD_CLIENT_SECRET",
    "DISCORD_REDIRECT_URI",
    "SESSION_SECRET"
  ]);

  if (missing.length) {
    return new Response(
      "Server setup incomplete: " + missing.join(", "),
      { status: 503 }
    );
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");

  const saved = cookie(request, STATE_COOKIE) || "";
  const dot = saved.lastIndexOf(".");

  const valid =
    Boolean(code && state && dot > 0) &&
    saved.slice(0, dot) === state &&
    await verifySignature(
      state,
      saved.slice(dot + 1),
      env.SESSION_SECRET
    );

  if (!valid) {
    return redirect("/", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  const tokenRes = await fetch(
    "https://discord.com/api/oauth2/token",
    {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded"
      },
      body: new URLSearchParams({
        client_id: env.DISCORD_CLIENT_ID,
        client_secret: env.DISCORD_CLIENT_SECRET,
        grant_type: "authorization_code",
        code,
        redirect_uri: env.DISCORD_REDIRECT_URI
      })
    }
  );

  if (!tokenRes.ok) {
    console.error("Discord token exchange failed", tokenRes.status);

    return redirect("/", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  const token = await tokenRes.json();

  const userRes = await fetch(
    "https://discord.com/api/users/@me",
    {
      headers: {
        Authorization: "Bearer " + token.access_token
      }
    }
  );

  if (!userRes.ok) {
    console.error("Discord user lookup failed", userRes.status);

    return redirect("/", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  const user = await userRes.json();

  if (!user.id || !user.username) {
    return redirect("/", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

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

  const sig = await sign(payload, env.SESSION_SECRET);

  const headers = new Headers({
    Location: new URL("/dashboard.html", request.url).toString(),
    "Cache-Control": "no-store"
  });

  headers.append(
    "Set-Cookie",
    setCookie(
      SESSION_COOKIE,
      payload + "." + sig,
      SESSION_TTL
    )
  );

  headers.append(
    "Set-Cookie",
    clearCookie(STATE_COOKIE)
  );

  return new Response(null, {
    status: 302,
    headers
  });
}

/* =========================================
   USER API
========================================= */

async function currentUser(request, env) {
  const auth = await requireUser(request, env);

  return auth.response || json({
    authenticated: true,
    user: auth.user,
    isAdmin: adminIds(env).has(auth.user.discord_id)
  });
}

async function memberList(env) {
  const { results = [] } = await env.DB.prepare(`
    SELECT username, global_name, avatar, bloxd_username, updated_at
    FROM users
    WHERE verified=1
    ORDER BY username COLLATE NOCASE
    LIMIT 200
  `).all();

  return json({ members: results });
}

async function startVerification(request, env) {
  const auth = await requireUser(request, env);

  if (auth.response) return auth.response;

  if (auth.user.verified === 1) {
    return json({
      error: "This account is already verified",
      verified: true
    }, 409);
  }

  const now = Math.floor(Date.now() / 1000);

  await env.DB.prepare(`
    UPDATE verification_codes
    SET used=1
    WHERE discord_id=? AND used=0
  `).bind(auth.user.discord_id).run();

  let code = makeCode();

  for (let tries = 0; tries < 4; tries++) {
    try {
      await env.DB.prepare(`
        INSERT INTO verification_codes
          (code, discord_id, bloxd_username, expires_at, used)
        VALUES (?, ?, '', ?, 0)
      `).bind(
        code,
        auth.user.discord_id,
        now + 15 * 60
      ).run();

      return json({
        ok: true,
        code,
        expiresAt: now + 15 * 60,
        worldCommand: "!d3coy " + code
      });
    } catch (e) {
      if (tries === 3) throw e;
      code = makeCode();
    }
  }
}

/* =========================================
   ADMIN PENDING VERIFICATIONS
========================================= */

async function adminPending(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const now = Math.floor(Date.now() / 1000);

  const { results = [] } = await env.DB.prepare(`
    SELECT
      c.code,
      c.discord_id,
      c.expires_at,
      c.created_at,
      u.username AS discord_username,
      u.global_name
    FROM verification_codes c
    LEFT JOIN users u ON u.discord_id=c.discord_id
    WHERE c.used=0 AND c.expires_at>?
    ORDER BY c.created_at ASC
    LIMIT 100
  `).bind(now).all();

  return json({ pending: results });
}

/* =========================================
   ADMIN APPROVE VERIFICATION CODE
========================================= */

async function adminVerify(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);

  const code = cleanString(body?.code, 16).toUpperCase();
  const bloxdUsername = cleanString(body?.bloxd_username, 32);
  const bloxdPlayerId = cleanString(body?.bloxd_player_id, 128);

  if (
    !/^[A-HJ-NP-Z2-9]{8}$/.test(code) ||
    !bloxdUsername ||
    !bloxdPlayerId
  ) {
    return json({
      error: "Enter a valid 8-character code, Bloxd username, and permanent player ID."
    }, 400);
  }

  const now = Math.floor(Date.now() / 1000);

  const challenge = await env.DB.prepare(`
    SELECT code, discord_id
    FROM verification_codes
    WHERE code=? AND used=0 AND expires_at>?
  `).bind(code, now).first();

  if (!challenge) {
    return json({
      error: "That code is invalid, expired, or already used."
    }, 404);
  }

  const user = await env.DB.prepare(`
    SELECT discord_id
    FROM users
    WHERE discord_id=?
  `).bind(challenge.discord_id).first();

  if (!user) {
    return json({
      error: "The Discord account for this code no longer exists."
    }, 404);
  }

  const duplicate = await env.DB.prepare(`
    SELECT discord_id
    FROM users
    WHERE bloxd_player_id=?
      AND discord_id<>?
      AND verified=1
  `).bind(
    bloxdPlayerId,
    challenge.discord_id
  ).first();

  if (duplicate) {
    return json({
      error: "That Bloxd player ID is already linked to another verified Discord account."
    }, 409);
  }

  const consume = await env.DB.prepare(`
    UPDATE verification_codes
    SET used=1, bloxd_username=?
    WHERE code=? AND used=0 AND expires_at>?
  `).bind(
    bloxdUsername,
    code,
    now
  ).run();

  if (!consume.meta || consume.meta.changes !== 1) {
    return json({
      error: "That code was just used or expired. Refresh and try again."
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
    bloxdUsername,
    bloxdPlayerId,
    challenge.discord_id
  ).run();

  await env.DB.prepare(`
    INSERT INTO admin_audit
      (actor_discord_id, target_discord_id, action, details, created_at)
    VALUES (?, ?, 'verify_code', ?, CURRENT_TIMESTAMP)
  `).bind(
    auth.user.discord_id,
    challenge.discord_id,
    JSON.stringify({
      code,
      bloxdUsername,
      bloxdPlayerId
    })
  ).run();

  await sendVerificationDM(challenge.discord_id, env);

  return json({
    ok: true,
    message: "Account verified and linked.",
    discord_id: challenge.discord_id,
    bloxd_username: bloxdUsername
  });
}

/* =========================================
   ADMIN MANUAL VERIFICATION
========================================= */

async function adminManualAdd(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);

  const discordId = cleanString(body?.discord_id, 32);
  const bloxdUsername = cleanString(body?.bloxd_username, 32);
  const bloxdPlayerId = cleanString(body?.bloxd_player_id, 128);

  if (
    !/^\d{17,20}$/.test(discordId) ||
    !bloxdUsername ||
    !bloxdPlayerId
  ) {
    return json({
      error: "Provide a valid Discord user ID, Bloxd username, and permanent Bloxd player ID."
    }, 400);
  }

  const user = await env.DB.prepare(`
    SELECT discord_id
    FROM users
    WHERE discord_id=?
  `).bind(discordId).first();

  if (!user) {
    return json({
      error: "That Discord user must sign in to D3COY Verify once before you can link them."
    }, 404);
  }

  const duplicate = await env.DB.prepare(`
    SELECT discord_id
    FROM users
    WHERE bloxd_player_id=?
      AND discord_id<>?
      AND verified=1
  `).bind(
    bloxdPlayerId,
    discordId
  ).first();

  if (duplicate) {
    return json({
      error: "That Bloxd player ID is already linked to another verified Discord account."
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
    bloxdUsername,
    bloxdPlayerId,
    discordId
  ).run();

  await env.DB.prepare(`
    INSERT INTO admin_audit
      (actor_discord_id, target_discord_id, action, details, created_at)
    VALUES (?, ?, 'manual_verify', ?, CURRENT_TIMESTAMP)
  `).bind(
    auth.user.discord_id,
    discordId,
    JSON.stringify({
      bloxdUsername,
      bloxdPlayerId
    })
  ).run();

  await sendVerificationDM(discordId, env);

  return json({
    ok: true,
    message: "Manual admin verification saved."
  });
}

/* =========================================
   ADMIN REMOVE VERIFICATION
========================================= */

async function adminRemove(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const body = await readJson(request);
  const discordId = cleanString(body?.discord_id, 32);

  if (!/^\d{17,20}$/.test(discordId)) {
    return json({
      error: "Enter a valid Discord user ID."
    }, 400);
  }

  await env.DB.prepare(`
    UPDATE users
    SET verified=0,
        bloxd_username=NULL,
        bloxd_player_id=NULL,
        updated_at=CURRENT_TIMESTAMP
    WHERE discord_id=?
  `).bind(discordId).run();

  await env.DB.prepare(`
    INSERT INTO admin_audit
      (actor_discord_id, target_discord_id, action, details, created_at)
    VALUES (?, ?, 'unverify', '{}', CURRENT_TIMESTAMP)
  `).bind(auth.user.discord_id, discordId).run();

  return json({
    ok: true,
    message: "Verification removed."
  });
}

/* =========================================
   ADMIN VIEW MEMBER
========================================= */

async function adminView(request, env) {
  const auth = await requireAdmin(request, env);

  if (auth.response) return auth.response;

  const url = new URL(request.url);
  const discordId = cleanString(
    url.searchParams.get("discord_id"),
    32
  );

  if (!/^\d{17,20}$/.test(discordId)) {
    return json({
      error: "Provide a Discord user ID."
    }, 400);
  }

  const user = await env.DB.prepare(`
    SELECT
      discord_id,
      username,
      global_name,
      verified,
      bloxd_username,
      bloxd_player_id,
      created_at,
      updated_at
    FROM users
    WHERE discord_id=?
  `).bind(discordId).first();

  return user
    ? json({ user })
    : json({
        error: "User not found. They must sign in once first."
      }, 404);
}

/* =========================================
   DISCORD INTERACTION SIGNATURE CHECK
========================================= */

function hexToBytes(hex) {
  if (!/^[0-9a-f]{64}$/i.test(hex || "")) return null;

  const out = new Uint8Array(32);

  for (let i = 0; i < 32; i++) {
    out[i] = parseInt(
      hex.slice(i * 2, i * 2 + 2),
      16
    );
  }

  return out;
}

async function verifyDiscordRequest(request, env, rawBody) {
  const publicKey = hexToBytes(env.DISCORD_PUBLIC_KEY);

  const signature =
    request.headers.get("x-signature-ed25519") || "";

  const timestamp =
    request.headers.get("x-signature-timestamp") || "";

  if (
    !publicKey ||
    !/^[0-9a-f]{128}$/i.test(signature) ||
    !/^\d{1,20}$/.test(timestamp)
  ) {
    return false;
  }

  const age = Math.abs(
    Date.now() - Number(timestamp) * 1000
  );

  if (!Number.isFinite(age) || age > 5 * 60 * 1000) {
    return false;
  }

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      publicKey,
      { name: "Ed25519" },
      false,
      ["verify"]
    );

    const sig = new Uint8Array(
      signature.match(/.{2}/g).map(x => parseInt(x, 16))
    );

    const message = new TextEncoder().encode(
      timestamp + rawBody
    );

    return await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      sig,
      message
    );
  } catch (error) {
    console.error(
      "Discord signature verification error",
      error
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

function option(interaction, name) {
  return (interaction.data?.options || [])
    .find(x => x.name === name)?.value;
}

/* =========================================
   DISCORD /VERIFY COMMAND
========================================= */

async function botStartVerification(discordUser, env) {
  if (!discordUser?.id || !discordUser.username) {
    return "Could not identify your Discord account. Try again.";
  }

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
    discordUser.id,
    discordUser.username,
    discordUser.global_name || null,
    discordUser.avatar || null
  ).run();

  const existing = await env.DB.prepare(`
    SELECT verified, bloxd_username
    FROM users
    WHERE discord_id=?
  `).bind(discordUser.id).first();

  if (existing?.verified === 1) {
    return `Your account is already verified${
      existing.bloxd_username
        ? ` as **${existing.bloxd_username}**`
        : ""
    }.`;
  }

  const now = Math.floor(Date.now() / 1000);

  await env.DB.prepare(`
    UPDATE verification_codes
    SET used=1
    WHERE discord_id=? AND used=0
  `).bind(discordUser.id).run();

  let code = makeCode();

  for (let tries = 0; tries < 5; tries++) {
    try {
      await env.DB.prepare(`
        INSERT INTO verification_codes
          (code, discord_id, bloxd_username, expires_at, used)
        VALUES (?, ?, '', ?, 0)
      `).bind(
        code,
        discordUser.id,
        now + 15 * 60
      ).run();

      return `**Your D3COY verification code:** \`${code}\`

1. Join the D3COY verification world in Bloxd.io.
2. Enter \`!d3coy ${code}\` in chat.
3. An administrator will review the world log and approve your link.

Code expires in 15 minutes.

Website: ${SITE_URL}`;
    } catch (error) {
      if (tries === 4) throw error;
      code = makeCode();
    }
  }

  return "Could not create a code. Please try again.";
}

/* =========================================
   DISCORD INTERACTIONS
========================================= */

async function discordInteraction(request, env) {
  if (!env.DISCORD_PUBLIC_KEY) {
    return json({
      error: "Discord interactions are not configured."
    }, 503);
  }

  const rawBody = await request.text();

  if (!await verifyDiscordRequest(request, env, rawBody)) {
    return json({
      error: "Invalid Discord request signature."
    }, 401);
  }

  let interaction;

  try {
    interaction = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON." }, 400);
  }

  if (interaction.type === 1) {
    return json({ type: 1 });
  }

  if (interaction.type !== 2) {
    return discordReply("Unsupported interaction.");
  }

  const command = interaction.data?.name;
  const actor = interaction.member?.user || interaction.user;

  if (command === "verify") {
    return discordReply(
      await botStartVerification(actor, env)
    );
  }

  /* =====================================
     /REGISTERED
     STAFF ROLE ONLY
  ===================================== */

  if (command === "registered") {
    const memberRoles = interaction.member?.roles || [];

    if (!memberRoles.includes(STAFF_ROLE_ID)) {
      return discordReply(
        "You do not have permission to use /registered."
      );
    }

    const { results = [] } = await env.DB.prepare(`
      SELECT username, global_name, bloxd_username
      FROM users
      WHERE verified=1
      ORDER BY username COLLATE NOCASE
      LIMIT 40
    `).all();

    if (!results.length) {
      return discordReply(
        "There are currently no verified members."
      );
    }

    const lines = results.map((user, index) =>
      `${index + 1}. ${user.global_name || user.username} — ${
        user.bloxd_username || "Bloxd name unavailable"
      }`
    );

    let content =
      "**D3COY Registered Members**\n\n" +
      lines.join("\n");

    if (content.length > 1850) {
      content =
        content.slice(0, 1800) +
        "\n\nList shortened to fit Discord's message limit.";
    }

    return discordReply(content);
  }

  /* =====================================
     ADMIN COMMANDS
  ===================================== */

  const isAdmin = Boolean(
    actor?.id && adminIds(env).has(actor.id)
  );

  if (!["view", "verify-add", "verify-remove"].includes(command)) {
    return discordReply("Unknown D3COY command.");
  }

  if (!isAdmin) {
    return discordReply("Administrator access required.");
  }

  const target = option(interaction, "user");

  if (!/^\d{17,20}$/.test(String(target || ""))) {
    return discordReply("Select a valid Discord user.");
  }

  /* =====================================
     /VIEW
  ===================================== */

  if (command === "view") {
    const user = await env.DB.prepare(`
      SELECT
        discord_id,
        username,
        global_name,
        verified,
        bloxd_username,
        bloxd_player_id,
        created_at,
        updated_at
      FROM users
      WHERE discord_id=?
    `).bind(target).first();

    if (!user) {
      return discordReply(
        "That member has not signed into the D3COY website yet."
      );
    }

    return discordReply(
      `**D3COY member lookup**
Discord: <@${user.discord_id}>
Status: ${user.verified ? "Verified" : "Not verified"}
Bloxd username: ${user.bloxd_username || "Not linked"}
Bloxd player ID: ${user.bloxd_player_id || "Not recorded"}`
    );
  }

  /* =====================================
     /VERIFY-ADD
  ===================================== */

  if (command === "verify-add") {
    const bloxdUsername = cleanString(
      option(interaction, "bloxd_username"),
      32
    );

    const bloxdPlayerId = cleanString(
      option(interaction, "bloxd_player_id"),
      128
    );

    if (!bloxdUsername || !bloxdPlayerId) {
      return discordReply(
        "Provide both a Bloxd username and permanent player ID."
      );
    }

    const user = await env.DB.prepare(`
      SELECT discord_id
      FROM users
      WHERE discord_id=?
    `).bind(target).first();

    if (!user) {
      return discordReply(
        "That member must sign into the D3COY website once before manual linking."
      );
    }

    const duplicate = await env.DB.prepare(`
      SELECT discord_id
      FROM users
      WHERE bloxd_player_id=?
        AND discord_id<>?
        AND verified=1
    `).bind(
      bloxdPlayerId,
      target
    ).first();

    if (duplicate) {
      return discordReply(
        "That Bloxd player ID is already linked to another verified account."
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
      bloxdUsername,
      bloxdPlayerId,
      target
    ).run();

    await env.DB.prepare(`
      INSERT INTO admin_audit
        (actor_discord_id, target_discord_id, action, details)
      VALUES (?, ?, 'discord_manual_verify', ?)
    `).bind(
      actor.id,
      target,
      JSON.stringify({
        bloxdUsername,
        bloxdPlayerId
      })
    ).run();

    await sendVerificationDM(target, env);

    return discordReply(
      `Successfully verified <@${target}> as **${bloxdUsername}**.`
    );
  }

  /* =====================================
     /VERIFY-REMOVE
  ===================================== */

  if (command === "verify-remove") {
    await env.DB.prepare(`
      UPDATE users
      SET verified=0,
          bloxd_username=NULL,
          bloxd_player_id=NULL,
          updated_at=CURRENT_TIMESTAMP
      WHERE discord_id=?
    `).bind(target).run();

    await env.DB.prepare(`
      INSERT INTO admin_audit
        (actor_discord_id, target_discord_id, action, details)
      VALUES (?, ?, 'discord_unverify', '{}')
    `).bind(
      actor.id,
      target
    ).run();

    return discordReply(
      `Removed D3COY verification from <@${target}>.`
    );
  }

  return discordReply("Unknown D3COY command.");
}

/* =========================================
   API ROUTER
========================================= */

async function api(request, env) {
  const path = new URL(request.url).pathname;

  if (
    request.method === "POST" &&
    path === "/api/discord/interactions"
  ) {
    return discordInteraction(request, env);
  }

  if (
    request.method === "GET" &&
    path === "/api/health"
  ) {
    try {
      await env.DB.prepare("SELECT 1 AS ok").first();

      return json({
        ok: true,
        database: "connected",
        oauthConfigured: missingEnv(env, [
          "DISCORD_CLIENT_ID",
          "DISCORD_CLIENT_SECRET",
          "DISCORD_REDIRECT_URI",
          "SESSION_SECRET"
        ]).length === 0
      });
    } catch (e) {
      console.error("D1 health check failed", e);

      return json({
        ok: false,
        database: "unavailable"
      }, 503);
    }
  }

  if (
    request.method === "GET" &&
    path === "/api/auth/login"
  ) return login(request, env);

  if (
    request.method === "GET" &&
    path === "/api/auth/callback"
  ) return oauthCallback(request, env);

  if (
    request.method === "GET" &&
    path === "/api/auth/logout"
  ) {
    return redirect("/", request, {
      "Set-Cookie": clearCookie(SESSION_COOKIE)
    });
  }

  if (
    request.method === "GET" &&
    path === "/api/me"
  ) return currentUser(request, env);

  if (
    request.method === "GET" &&
    path === "/api/members"
  ) return memberList(env);

  if (
    request.method === "POST" &&
    path === "/api/verification/start"
  ) return startVerification(request, env);

  if (
    request.method === "GET" &&
    path === "/api/admin/pending"
  ) return adminPending(request, env);

  if (
    request.method === "POST" &&
    path === "/api/admin/verify"
  ) return adminVerify(request, env);

  if (
    request.method === "POST" &&
    path === "/api/admin/manual-add"
  ) return adminManualAdd(request, env);

  if (
    request.method === "POST" &&
    path === "/api/admin/remove"
  ) return adminRemove(request, env);

  if (
    request.method === "GET" &&
    path === "/api/admin/view"
  ) return adminView(request, env);

  return json({ error: "Not found" }, 404);
}

/* =========================================
   WORKER ENTRY POINT
========================================= */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env);
      } catch (error) {
        console.error(
          "D3COY Verify request failed",
          error
        );

        return json({
          error: "Internal server error"
        }, 500);
      }
    }

    if (!env.ASSETS) {
      return new Response(
        "Static asset binding ASSETS is missing.",
        { status: 500 }
      );
    }

    return env.ASSETS.fetch(request);
  }
};
