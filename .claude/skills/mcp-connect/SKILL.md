---
name: mcp-connect
description: Check that every API-key MCP server (stitch, render, github, and any other server in .mcp.json or an enabled plugin) is connected, find missing or bad keys in the environment and .env, and reconnect. Use it when the SessionStart hook reports MCP servers that cannot authenticate, when a tool call fails because an MCP server is not connected, when the system notes say a server "failed to connect", or when the user says "connect mcp", "mcp is down", "reconnect stitch/render/github", or "check my api keys".
---

# MCP connect

A SessionStart hook (`.claude/settings.json`) runs `check.mjs --hook` at the start of every session. It prints nothing when every server is fine. When something fails, it asks you to run this skill.

Claude Code fills `${VAR}` in MCP headers from **its own process environment**, which it reads once at launch. It does not read `.env`. A key that is only in `.env` therefore leaves the server without auth, even though the stitch-sync scripts can still find it.

**Keep each key in both places.** This user keeps every MCP key in the repo's `.env` (gitignored) _and_ in the Windows user environment. When you set or change a key, write it to both, and check that each one reads back the same value without printing it.

| Key                            | Source                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_STITCH_API_KEY`        | Stitch settings                                                                                                                                                                       |
| `RENDER_API_KEY`               | Render dashboard → Account settings → API keys                                                                                                                                        |
| `GITHUB_PERSONAL_ACCESS_TOKEN` | The `gh` login token (`gh auth token`, prefix `gho_`). It changes when the user runs `gh auth logout` or signs in again, so a GitHub 401 or 400 usually means it needs copying again. |

## Steps

1. **Check.** Run `node .claude/skills/mcp-connect/check.mjs`. For each key-based server it prints `server`, `source`, `ok`, `keys` (each var's state: `env`, `dotenv-only` or `missing`), `httpStatus`, and `httpStatusWithDotenv` when it retried with the `.env` value. The output never includes key values. Never print or echo them yourself either.
2. **Reconnect** each server with `ok: false` whose keys are all `env`. The key is in place, so the failure is probably temporary. Call ToolSearch with the query `+<server>` (for example `+stitch`). That makes Claude Code connect again. Then run the check again.
3. **Fix keys** for the rest, depending on the key state:
   - `dotenv-only`: if `httpStatusWithDotenv` is below 400, the key in `.env` works. Claude Code just can't see it. Offer to save it to the Windows user environment with `powershell -NoProfile -Command "[Environment]::SetEnvironmentVariable('<VAR>', (Get-Content .env | ? { $_ -match '^<VAR>=' } | % { $_ -replace '^<VAR>=','' }), 'User')"`, which keeps the value off the command line. Ask the user first: this writes a secret to their profile. Afterwards they must restart VS Code, because a running process never sees new environment variables.
   - `dotenv-only` with `httpStatusWithDotenv` of 401 or 403: the key in `.env` was rejected. Tell the user to replace it.
   - `missing`: tell the user which variable to set and where to get it (see the table above). Don't invent a value.
   - `env` but HTTP 401 or 403: the key is set but rejected, probably expired. Ask the user to rotate it.
   - **GitHub**, whether the token is missing or rejected: ask the user whether to copy the token from `gh` again. If they agree, save it in both places without putting the token on a command line, then check both read back the same value:
     ```powershell
     $v = (gh auth token).Trim()
     [Environment]::SetEnvironmentVariable('GITHUB_PERSONAL_ACCESS_TOKEN', $v, 'User')
     $lines = @(Get-Content .env | ? { $_ -notmatch '^GITHUB_PERSONAL_ACCESS_TOKEN=' }) + "GITHUB_PERSONAL_ACCESS_TOKEN=$v"
     [IO.File]::WriteAllLines((Resolve-Path .env), [string[]]$lines)  # UTF-8, no BOM, works on PowerShell 5.1
     ```
     If `gh auth status` shows the user isn't signed in, ask them to run `gh auth login` first.
4. **Report** one line per server, for example `stitch: connected`, `github: GITHUB_PERSONAL_ACCESS_TOKEN missing; set it and restart`. If every server is ok, say `MCP: all connected` and stop.

For safety, a key is only ever sent over https to the host it belongs to, listed in `KEY_HOSTS` in `check.mjs`, and redirects are refused. A server whose key isn't listed there only gets a check that the key exists, with no network call. To probe a new server, add a row to `KEY_HOSTS`.

Servers without `${VAR}` keys (OAuth servers such as slack or figma, and stdio servers such as playwright) are not checked. They need `/mcp` in an interactive session.

Self-test for the `.env` parser: `node .claude/skills/mcp-connect/check.mjs --selftest`.
