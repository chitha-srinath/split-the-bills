---
name: mcp-connect
description: Check that every API-key MCP server (stitch, render, github, and any other server in .mcp.json or an enabled plugin) is connected, find missing or bad keys in the environment and .env, and reconnect. Use it when the SessionStart hook reports MCP servers that cannot authenticate, when a tool call fails because an MCP server is not connected, when the system notes say a server "failed to connect", or when the user says "connect mcp", "mcp is down", "reconnect stitch/render/github", or "check my api keys".
---

# MCP connect

A SessionStart hook (`.claude/settings.json`) runs `check.mjs --hook` at the start of every session. It prints nothing when every server is fine. When something fails, it asks you to run this skill.

Claude Code fills `${VAR}` in MCP headers from **its own process environment**, which it reads once at launch. It does not read `.env`. A key that is only in `.env` therefore leaves the server without auth, even though the stitch-sync scripts can still find it.

## Steps

1. **Check.** Run `node .claude/skills/mcp-connect/check.mjs`. For each key-based server it prints `server`, `source`, `ok`, `keys` (each var's state: `env`, `dotenv-only` or `missing`), `httpStatus`, and `httpStatusWithDotenv` when it retried with the `.env` value. The output never includes key values. Never print or echo them yourself either.
2. **Reconnect** each server with `ok: false` whose keys are all `env`. The key is in place, so the failure is probably temporary. Call ToolSearch with the query `+<server>` (for example `+stitch`). That makes Claude Code connect again. Then run the check again.
3. **Fix keys** for the rest, depending on the key state:
   - `dotenv-only`: if `httpStatusWithDotenv` is below 400, the key in `.env` works. Claude Code just can't see it. Offer to save it to the Windows user environment with `powershell -NoProfile -Command "[Environment]::SetEnvironmentVariable('<VAR>', (Get-Content .env | ? { $_ -match '^<VAR>=' } | % { $_ -replace '^<VAR>=','' }), 'User')"`, which keeps the value off the command line. Ask the user first: this writes a secret to their profile. Afterwards they must restart VS Code, because a running process never sees new environment variables.
   - `dotenv-only` with `httpStatusWithDotenv` of 401 or 403: the key in `.env` was rejected. Tell the user to replace it.
   - `missing`: tell the user which variable to set, and where to create the key (`GITHUB_PERSONAL_ACCESS_TOKEN`: github.com/settings/tokens; `RENDER_API_KEY`: Render dashboard → Account settings → API keys; `GOOGLE_STITCH_API_KEY`: Stitch settings). Don't invent a value.
   - `env` but HTTP 401 or 403: the key is set but rejected, probably expired. Ask the user to rotate it.
4. **Report** one line per server, for example `stitch: connected`, `github: GITHUB_PERSONAL_ACCESS_TOKEN missing; set it and restart`. If every server is ok, say `MCP: all connected` and stop.

For safety, a key is only ever sent over https to the host it belongs to, listed in `KEY_HOSTS` in `check.mjs`, and redirects are refused. A server whose key isn't listed there only gets a check that the key exists, with no network call. To probe a new server, add a row to `KEY_HOSTS`.

Servers without `${VAR}` keys (OAuth servers such as slack or figma, and stdio servers such as playwright) are not checked. They need `/mcp` in an interactive session.

Self-test for the `.env` parser: `node .claude/skills/mcp-connect/check.mjs --selftest`.
