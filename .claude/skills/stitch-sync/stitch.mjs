#!/usr/bin/env node
// Stitch change detector. Talks to the Stitch MCP endpoint over HTTP so it works without the MCP server loaded.
// Usage:
//   node stitch.mjs check [--all]  -> prints {status, changes}; status: unchanged | baseline | changed
//                                     on "changed", writes pending.json + screens/<id>.html for the agent
//   node stitch.mjs commit         -> promotes pending.json to state.json (run after a successful sync)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DIR = join(ROOT, ".claude/stitch-sync");
const STATE = join(DIR, "state.json");
const PENDING = join(DIR, "pending.json");
const DEFAULT_PROJECT = "902564303508199472";

function apiKey() {
  if (process.env.GOOGLE_STITCH_API_KEY) return process.env.GOOGLE_STITCH_API_KEY;
  const env = join(ROOT, ".env");
  const line =
    existsSync(env) &&
    readFileSync(env, "utf8")
      .split(/\r?\n/)
      .find((l) => l.startsWith("GOOGLE_STITCH_API_KEY="));
  const key =
    line &&
    line
      .slice(line.indexOf("=") + 1)
      .trim()
      .replace(/^"|"$/g, "");
  if (!key) throw new Error("GOOGLE_STITCH_API_KEY not set (env or .env)");
  return key;
}

let rpcId = 0;
async function call(name, args) {
  const res = await fetch("https://stitch.googleapis.com/mcp", {
    method: "POST",
    headers: {
      "X-Goog-Api-Key": apiKey(),
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  if (!res.ok) throw new Error(`Stitch ${name}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error || body.result?.isError)
    throw new Error(`Stitch ${name}: ${JSON.stringify(body.error ?? body.result.content)}`);
  return body.result.structuredContent ?? JSON.parse(body.result.content[0].text);
}

const read = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null);
const write = (f, v) => (
  mkdirSync(dirname(f), { recursive: true }),
  writeFileSync(f, JSON.stringify(v, null, 2) + "\n")
);

async function check(all) {
  const state = read(STATE) ?? { projectId: DEFAULT_PROJECT, screens: {} };
  const project = await call("get_project", { name: `projects/${state.projectId}` });
  if (!all && state.projectUpdateTime === project.updateTime)
    return { status: "unchanged", changes: [] };

  const { screens = [] } = await call("list_screens", { projectId: state.projectId });
  const snapshot = {
    projectId: state.projectId,
    projectUpdateTime: project.updateTime,
    screens: {},
  };
  const htmls = {};
  await Promise.all(
    screens.map(async (s) => {
      const id = s.name.split("/").pop();
      const { html } = await call("download_file", { name: s.htmlCode.name });
      htmls[id] = html;
      snapshot.screens[id] = {
        title: s.title,
        deviceType: s.deviceType,
        fingerprint: createHash("sha256").update(html).digest("hex"),
      };
    }),
  );

  const firstRun = Object.keys(state.screens).length === 0;
  if (firstRun && !all) {
    write(STATE, snapshot);
    return { status: "baseline", changes: [], screens: Object.keys(snapshot.screens).length };
  }
  const changes = Object.entries(snapshot.screens)
    .filter(([id, s]) => all || state.screens[id]?.fingerprint !== s.fingerprint)
    .map(([id, s]) => ({
      id,
      title: s.title,
      deviceType: s.deviceType,
      kind: state.screens[id] ? "changed" : "new",
      htmlPath: join(DIR, "screens", `${id}.html`),
    }));
  if (!changes.length) {
    write(STATE, snapshot); // project touched but no screen content changed
    return { status: "unchanged", changes: [] };
  }
  mkdirSync(join(DIR, "screens"), { recursive: true });
  for (const c of changes) writeFileSync(c.htmlPath, htmls[c.id]);
  write(PENDING, snapshot);
  return { status: "changed", projectId: state.projectId, changes };
}

const [cmd, flag] = process.argv.slice(2);
if (cmd === "check") console.log(JSON.stringify(await check(flag === "--all"), null, 2));
else if (cmd === "commit") {
  if (!existsSync(PENDING)) throw new Error("nothing pending");
  renameSync(PENDING, STATE);
  console.log("state updated");
} else {
  console.error("usage: node stitch.mjs check [--all] | commit");
  process.exit(2);
}
