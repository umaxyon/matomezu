// Claude Code の端末版。WSL・Linux だけ。サインインの代わりに ANTHROPIC_BASE_URL で偽のモデルにつなぐ
import { cpSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_CLAUDE ?? Bun.which("claude") ?? "claude"

export const claudeTerminal = inTerminal({
  title: "WSL の Claude Code 端末版",
  plugin: "リポジトリの clients/claude-code の写しを --plugin-dir で渡した（マーケットプレイスからの導入は確かめていない）",
  program,
  command: (place, session) =>
    `${program()} --permission-mode default --plugin-dir ${join(place.dir, "plugin")} --allowedTools mcp__plugin_matomezu_matomezu${session ? ` --resume ${session}` : ""}`,
  ready: screen => /^❯/m.test(screen) && /\? for shortcuts| mode on/.test(screen) && !screen.includes("esc to interrupt"),
  quit: "/exit",
  own: ["CLAUDE_CONFIG_DIR"],
  prepare: (place, url) => {
    const config = join(place.dir, "claude")
    mkdirSync(config, { recursive: true })
    // Claude Code はプラグインのフォルダに型のファイルを書くので、写しを渡す
    cpSync(join(place.repo, "clients/claude-code"), join(place.dir, "plugin"), { recursive: true })
    const known = { hasCompletedOnboarding: true, projects: { [place.work]: { hasTrustDialogAccepted: true } } }
    writeFileSync(join(config, ".claude.json"), JSON.stringify(known))
    // 会話のフォルダの上にある、ふだんの指示の文を読まない
    const excludes = [`${homedir()}/.claude/**`, `${homedir()}/CLAUDE.md`, `${homedir()}/CLAUDE.local.md`]
    writeFileSync(join(config, "settings.json"), JSON.stringify({ claudeMdExcludes: excludes }))
    return {
      CLAUDE_CONFIG_DIR: config,
      ANTHROPIC_BASE_URL: url.replace(/\/v1$/, ""),
      ANTHROPIC_AUTH_TOKEN: "fake",
      // 偽のモデルは、ツールを探してから呼ぶ事をしない
      ENABLE_TOOL_SEARCH: "false",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      DISABLE_AUTOUPDATER: "1",
    }
  },
})
