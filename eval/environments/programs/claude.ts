// Claude Code の端末版。WSL・Linux だけ。サインインの代わりに ANTHROPIC_BASE_URL で偽のモデルにつなぐ
import { cpSync, mkdirSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { inTmux, screenOf, shows, typeIn } from "../tool/tmux"
import { baseEnv, type EnvProgram, type Launch, type Model, type Place } from "./program"

const program = () => process.env.EVAL_CLAUDE ?? Bun.which("claude") ?? "claude"
const socketOf = (place: Place) => join(place.dir, "t")
// 文を待っている画面
const ready = (screen: string) => /^❯/m.test(screen) && /\? for shortcuts| mode on/.test(screen) && !screen.includes("esc to interrupt")

const envOf = (place: Place, model: Model): Record<string, string> => {
  if (!("fake" in model)) throw new Error("本物のモデルは、サインインが要るので道具では流さない（README の「道具の無い環境」）")
  return {
    ...baseEnv(place),
    CLAUDE_CONFIG_DIR: join(place.dir, "claude"),
    ANTHROPIC_BASE_URL: model.fake.replace(/\/v1$/, ""),
    ANTHROPIC_AUTH_TOKEN: "fake",
    // 偽のモデルは、ツールを探してから呼ぶ事をしない
    ENABLE_TOOL_SEARCH: "false",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  }
}
const command = (place: Place) =>
  `${program()} --permission-mode default --plugin-dir ${join(place.dir, "plugin")} --allowedTools mcp__plugin_matomezu_matomezu`

let env: Record<string, string> = {}

export const claudeTerminal: EnvProgram = {
  title: "WSL の Claude Code 端末版",
  plugin: "リポジトリの clients/claude-code の写しを --plugin-dir で渡した（マーケットプレイスからの導入は確かめていない）",
  humanOpen: ["道具が出した tmux のコマンドを別の端末で打って、画面を開く"],
  humanReopen: "/exit で閉じる。道具がもう一度開いたら、同じ tmux のコマンドを打つ",
  version: () => Bun.spawnSync([program(), "--version"]).stdout.toString().trim(),
  hands: {
    type: (place, text) => typeIn(socketOf(place), text, ready),
    shows: (place, text) => shows(socketOf(place), text),
    quit: place => typeIn(socketOf(place), "/exit", ready),
    compact: "/compact",
    screen: place => screenOf(socketOf(place)),
  },
  started: async place => {
    try {
      return ready(screenOf(socketOf(place)))
    } catch {
      return false
    }
  },
  resume: async (place, session, text) => {
    const other = Bun.spawn(inTmux(join(place.dir, "t2"), place.work, `${command(place)} --resume ${session}`), { cwd: place.work, env, stdio: ["ignore", "ignore", "ignore"] })
    other.unref()
    await typeIn(join(place.dir, "t2"), text, ready)
    return async () => {
      await typeIn(join(place.dir, "t2"), "/exit", ready)
      await other.exited
    }
  },
  prepare: async (place, model): Promise<Launch> => {
    env = envOf(place, model)
    mkdirSync(join(place.dir, "claude"), { recursive: true })
    mkdirSync(env.HOME as string, { recursive: true })
    // Claude Code はプラグインのフォルダに型のファイルを書くので、写しを渡す
    cpSync(join(place.repo, "clients/claude-code"), join(place.dir, "plugin"), { recursive: true })
    const known = { hasCompletedOnboarding: true, projects: { [place.work]: { hasTrustDialogAccepted: true } } }
    writeFileSync(join(place.dir, "claude/.claude.json"), JSON.stringify(known))
    // 会話のフォルダの上にある、ふだんの指示の文を読まない
    const excludes = [`${homedir()}/.claude/**`, `${homedir()}/CLAUDE.md`, `${homedir()}/CLAUDE.local.md`]
    writeFileSync(join(place.dir, "claude/settings.json"), JSON.stringify({ claudeMdExcludes: excludes }))
    console.log(`画面を開くコマンド: tmux -S ${socketOf(place)} attach`)
    const open = `if [ -e ${place.dir}/opened ]; then exec ${command(place)} --continue; else touch ${place.dir}/opened; exec ${command(place)}; fi`
    return { cmd: inTmux(socketOf(place), place.work, open), env, own: ["HOME", "MATOMEZU_HOME", "CLAUDE_CONFIG_DIR"] }
  },
}
