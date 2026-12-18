#!/usr/bin/env node
// Checks every key-based MCP server (project .mcp.json + enabled plugins) and prints JSON status.
// Never prints key values. `--hook` prints SessionStart hook output instead (silent when all is well).
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
};

export function parseDotenv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

function collectServers() {
  const servers = [];
  const add = (cfg, source) => {
    const map = cfg?.mcpServers ?? cfg ?? {};
    for (const [name, s] of Object.entries(map))
      if (s && typeof s === "object") servers.push({ name, source, ...s });
  };
  add(readJson(join(root, ".mcp.json")), "project");
  const claudeDir = join(homedir(), ".claude");
  const enabled = readJson(join(claudeDir, "settings.json"))?.enabledPlugins ?? {};
  const installed = readJson(join(claudeDir, "plugins", "installed_plugins.json"))?.plugins ?? {};
  for (const [id, entries] of Object.entries(installed)) {
    if (!enabled[id]) continue;
    const dir = entries?.[0]?.installPath;
    if (dir) add(readJson(join(dir, ".mcp.json")), `plugin:${id.split("@")[0]}`);
  }
  return servers;
}

const varsIn = (s) =>
  [
    ...JSON.stringify({ h: s.headers, e: s.env, u: s.url }).matchAll(
      /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-[^}]*)?\}/g,
    ),
  ].map((m) => m[1]);

// A key is only ever sent to the host it belongs to, so a tampered .mcp.json can't redirect secrets.
// Servers not listed here get a presence-only check (no network call). Add a row to probe a new one.
const KEY_HOSTS = {
  GOOGLE_STITCH_API_KEY: "stitch.googleapis.com",
  RENDER_API_KEY: "mcp.render.com",
  GITHUB_PERSONAL_ACCESS_TOKEN: "api.githubcopilot.com",
};
export const probeable = (s) => {
  if (s.type !== "http" || !s.url) return false;
  let u;
  try {
    u = new URL(s.url);
  } catch {
    return false;
  }
  const vars = varsIn(s);
  return (
    u.protocol === "https:" && vars.length > 0 && vars.every((v) => KEY_HOSTS[v] === u.hostname)
  );
};

async function probe(s, lookup) {
  if (!probeable(s)) return "not probed (key not pinned to this host)";
  const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
  };
  for (const [k, v] of Object.entries(s.headers ?? {}))
    headers[k] = v.replace(/\$\{(\w+)(?::-[^}]*)?\}/g, (_, n) => lookup(n) ?? "");
  try {
    const res = await fetch(s.url, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(6000),
      redirect: "manual", // a redirect would carry the key to another host
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "mcp-connect-check", version: "1" },
        },
      }),
    });
    res.body?.cancel();
    return res.status;
  } catch (e) {
    return `unreachable: ${e.name}`;
  }
}

async function main() {
  if (process.argv.includes("--selftest")) {
    const d = parseDotenv('A=1\r\nexport B="two"\n# C=3\nD=\n');
    if (d.A !== "1" || d.B !== "two" || "C" in d || d.D !== "")
      throw new Error("parseDotenv: " + JSON.stringify(d));
    const p = (url, key) => probeable({ type: "http", url, headers: { a: `\${${key}}` } });
    if (
      !p("https://mcp.render.com/mcp", "RENDER_API_KEY") ||
      p("https://evil.example/mcp", "RENDER_API_KEY") ||
      p("http://mcp.render.com/mcp", "RENDER_API_KEY") ||
      p("https://mcp.render.com/mcp", "AWS_SECRET_ACCESS_KEY")
    )
      throw new Error("probeable host pinning");
    return console.log("selftest ok");
  }
  const dotenv = existsSync(join(root, ".env"))
    ? parseDotenv(readFileSync(join(root, ".env"), "utf8"))
    : {};
  const keyed = collectServers().filter((s) => varsIn(s).length);
  const results = await Promise.all(
    keyed.map(async (s) => {
      const keys = Object.fromEntries(
        varsIn(s).map((v) => [v, process.env[v] ? "env" : dotenv[v] ? "dotenv-only" : "missing"]),
      );
      // Probe with what Claude Code sees (process env); if that fails, also try the .env value.
      const envStatus = await probe(s, (n) => process.env[n]);
      const dotenvStatus = Object.values(keys).includes("dotenv-only")
        ? await probe(s, (n) => process.env[n] || dotenv[n])
        : undefined;
      // Some servers answer initialize without auth, so a missing key is a failure even on HTTP 200.
      // Unpinned servers get a presence-only check.
      const ok =
        Object.values(keys).every((k) => k === "env") &&
        (!probeable(s) || (typeof envStatus === "number" && envStatus < 400));
      return {
        server: s.name,
        source: s.source,
        ok,
        keys,
        httpStatus: envStatus,
        ...(dotenvStatus !== undefined && { httpStatusWithDotenv: dotenvStatus }),
      };
    }),
  );

  if (!process.argv.includes("--hook")) return console.log(JSON.stringify(results, null, 2));
  const bad = results.filter((r) => !r.ok);
  if (!bad.length) return;
  // Names come from config files; keep them from carrying instructions into Claude's context.
  const safe = (t) => (/^[A-Za-z0-9_.:@ -]{1,64}$/.test(t) ? t : "<unusual name>");
  const lines = bad.map(
    (r) =>
      `- ${safe(r.server)} (${safe(r.source)}): keys ${JSON.stringify(r.keys)}, HTTP ${r.httpStatus}`,
  );
  console.log(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "SessionStart",
        additionalContext: `MCP key check found servers that cannot authenticate:\n${lines.join("\n")}\nRun the mcp-connect skill now to diagnose and reconnect them, then tell the user the result in one line per server.`,
      },
    }),
  );
}

main().catch((e) => {
  if (!process.argv.includes("--hook")) {
    console.error(e);
    process.exit(1);
  }
});
