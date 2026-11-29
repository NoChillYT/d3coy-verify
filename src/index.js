const SESSION_COOKIE = "d3coy_session";
const STATE_COOKIE = "d3coy_oauth_state";
const SESSION_TTL = 7 * 24 * 60 * 60;
const STATE_TTL = 10 * 60;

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
  try { return decodeURIComponent(item.slice(name.length + 1)); } catch { return null; }
}

function setCookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function clearCookie(name) {
  return setCookie(name, "", 0);
}

function redirect(path, request, headers = {}) {
  const responseHeaders = new Headers({
    Location: new URL(path, request.url).toString(),
    "Cache-Control": "no-store"
  });
  for (const [key, value] of Object.entries(headers)) responseHeaders.append(key, value);
  return new Response(null, { status: 302, headers: responseHeaders });
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64url(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  return atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
}

async function sign(value, secret) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return base64url(new Uint8Array(signature));
}

async function verify(value, signature, secret) {
  const expected = await sign(value, secret);
  if (expected.length !== signature.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) {
    difference |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  }
  return difference === 0;
}

function missingEnv(env, names) {
  return names.filter(name => !env[name]);
}

async function getSession(request, env) {
  if (!env.SESSION_SECRET) return null;
  const raw = cookie(request, SESSION_COOKIE);
  if (!raw) return null;
  const separator = raw.lastIndexOf(".");
  if (separator <= 0) return null;

  const payload = raw.slice(0, separator);
  const signature = raw.slice(separator + 1);
  if (!await verify(payload, signature, env.SESSION_SECRET)) return null;

  try {
    const session = JSON.parse(decodeBase64url(payload));
    if (!session.discordId || !Number.isFinite(session.iat)) return null;
    if (Date.now() - session.iat > SESSION_TTL * 1000) return null;
    if (session.iat > Date.now() + 60_000) return null;
    return session;
  } catch {
    return null;
  }
}

async function login(request, env) {
  const missing = missingEnv(env, [
    "DISCORD_CLIENT_ID", "DISCORD_REDIRECT_URI", "SESSION_SECRET"
  ]);
  if (missing.length) {
    return new Response("Server setup incomplete: " + missing.join(", "), { status: 503 });
  }

  const state = crypto.randomUUID();
  const signature = await sign(state, env.SESSION_SECRET);
  const discordUrl = new URL("https://discord.com/oauth2/authorize");
  discordUrl.searchParams.set("client_id", env.DISCORD_CLIENT_ID);
  discordUrl.searchParams.set("redirect_uri", env.DISCORD_REDIRECT_URI);
  discordUrl.searchParams.set("response_type", "code");
  discordUrl.searchParams.set("scope", "identify");
  discordUrl.searchParams.set("state", state);

  return new Response(null, {
    status: 302,
    headers: {
      Location: discordUrl.toString(),
      "Cache-Control": "no-store",
      "Set-Cookie": setCookie(STATE_COOKIE, state + "." + signature, STATE_TTL)
    }
  });
}

async function oauthCallback(request, env) {
  const missing = missingEnv(env, [
    "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET",
    "DISCORD_REDIRECT_URI", "SESSION_SECRET"
  ]);
  if (missing.length) {
    return new Response("Server setup incomplete: " + missing.join(", "), { status: 503 });
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const savedState = cookie(request, STATE_COOKIE) || "";
  const separator = savedState.lastIndexOf(".");
  const validState = Boolean(code && state && separator > 0) &&
    savedState.slice(0, separator) === state &&
    await verify(state, savedState.slice(separator + 1), env.SESSION_SECRET);

  if (!validState) {
    return redirect("/?error=oauth", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  const tokenResponse = await fetch("https://discord.com/api/oauth2/token", {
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

  if (!tokenResponse.ok) {
    console.error("Discord token exchange failed:", tokenResponse.status);
    return redirect("/?error=oauth", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  const token = await tokenResponse.json();
  const userResponse = await fetch("https://discord.com/api/users/@me", {
    headers: { Authorization: "Bearer " + token.access_token }
  });

  if (!userResponse.ok) {
    console.error("Discord user lookup failed:", userResponse.status);
    return redirect("/?error=oauth", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  const user = await userResponse.json();
  if (!user.id || !user.username) {
    return redirect("/?error=oauth", request, {
      "Set-Cookie": clearCookie(STATE_COOKIE)
    });
  }

  await env.DB.prepare(`
    INSERT INTO users (id, discord_id, username, global_name, avatar)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(discord_id) DO UPDATE SET
      username = excluded.username,
      global_name = excluded.global_name,
      avatar = excluded.avatar,
      updated_at = CURRENT_TIMESTAMP
  `).bind(
    crypto.randomUUID(),
    user.id,
    user.username,
    user.global_name || null,
    user.avatar || null
  ).run();

  const payload = base64url(new TextEncoder().encode(JSON.stringify({
    discordId: user.id,
    iat: Date.now()
  })));
  const signature = await sign(payload, env.SESSION_SECRET);

  const headers = new Headers({
    Location: new URL("/dashboard.html", request.url).toString(),
    "Cache-Control": "no-store"
  });
  headers.append("Set-Cookie", setCookie(SESSION_COOKIE, payload + "." + signature, SESSION_TTL));
  headers.append("Set-Cookie", clearCookie(STATE_COOKIE));
  return new Response(null, { status: 302, headers });
}

async function currentUser(request, env) {
  const session = await getSession(request, env);
  if (!session) return json({ authenticated: false }, 401);

  const user = await env.DB.prepare(`
    SELECT discord_id, username, global_name, avatar,
           verified, bloxd_username, created_at
    FROM users
    WHERE discord_id = ?
  `).bind(session.discordId).first();

  return user
    ? json({ authenticated: true, user })
    : json({ authenticated: false }, 401);
}

async function memberList(env) {
  const { results = [] } = await env.DB.prepare(`
    SELECT username, global_name, avatar, bloxd_username, updated_at
    FROM users
    WHERE verified = 1
    ORDER BY username COLLATE NOCASE
    LIMIT 200
  `).all();

  return json({ members: results });
}

async function api(request, env) {
  const path = new URL(request.url).pathname;

  if (request.method === "GET" && path === "/api/health") {
    try {
      await env.DB.prepare("SELECT 1 AS ok").first();
      return json({
        ok: true,
        database: "connected",
        oauthConfigured: missingEnv(env, [
          "DISCORD_CLIENT_ID", "DISCORD_CLIENT_SECRET",
          "DISCORD_REDIRECT_URI", "SESSION_SECRET"
        ]).length === 0
      });
    } catch (error) {
      console.error("D1 health check failed:", error);
      return json({ ok: false, database: "unavailable" }, 503);
    }
  }

  if (request.method === "GET" && path === "/api/auth/login") {
    return login(request, env);
  }
  if (request.method === "GET" && path === "/api/auth/callback") {
    return oauthCallback(request, env);
  }
  if (request.method === "GET" && path === "/api/auth/logout") {
    return redirect("/", request, {
      "Set-Cookie": clearCookie(SESSION_COOKIE)
    });
  }
  if (request.method === "GET" && path === "/api/me") {
    return currentUser(request, env);
  }
  if (request.method === "GET" && path === "/api/members") {
    return memberList(env);
  }

  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      try {
        return await api(request, env);
      } catch (error) {
        console.error("D3COY Verify request failed:", error);
        return json({ error: "Internal server error" }, 500);
      }
    }

    if (!env.ASSETS) {
      return new Response("Static asset binding ASSETS is missing.", { status: 500 });
    }

    return env.ASSETS.fetch(request);
  }
};
