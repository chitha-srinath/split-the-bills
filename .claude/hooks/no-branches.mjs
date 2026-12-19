// PreToolUse hook: this repo works on main only, so block creating git branches or worktrees.
let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  const { tool_name: tool, tool_input: input = {} } = JSON.parse(raw || "{}");
  const block = (why) => {
    process.stderr.write(
      `Blocked: ${why}. This repo never uses branches or worktrees; work and commit on main.\n`,
    );
    process.exit(2);
  };
  if (tool === "EnterWorktree") block("EnterWorktree");
  if (tool === "Agent" && input.isolation === "worktree") block('Agent isolation: "worktree"');
  if (tool === "Bash" || tool === "PowerShell") {
    const cmd = String(input.command ?? "");
    if (/\bgit\s+worktree\s+add\b/.test(cmd)) block("git worktree add");
    if (
      /\bgit\s+(checkout|switch)\b[^;&|\n]*\s(-b|-B|-c|-C|--create|--force-create|--orphan)\b/.test(
        cmd,
      )
    )
      block("creating a branch with checkout/switch");
    // `git branch <name>` creates; flags like -a, -d, --show-current only list/delete.
    if (/\bgit\s+branch\s+(?!-)[^\s;&|]+/.test(cmd)) block("git branch <name>");
  }
});
