// Codex の端末版（matomezu run の中）。WSL・Linux だけ。サインインの代わりに、設定の model_providers で偽のモデルにつなぐ
import { cpSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inTmux, screenOf, shows, typeIn } from "../tool/tmux"
import { baseEnv, type EnvProgram, type Launch, type Place } from "./program"

const program = () => process.env.EVAL_CODEX ?? Bun.which("codex") ?? "codex"
const socketOf = (place: Place) => join(place.dir, "t")
const ready = (screen: string) => /^› /m.test(screen) && screen.includes("? for shortcuts") && !screen.includes("esc to interrupt")

// 初めて動かすフックの承認。中身は、試しのフォルダに写した matomezu のフックだけ
const KNOWN = [{ asks: "Hooks need review", label: "Trust all and continue" }]

let env: Record<string, string> = {}
const run = (cmd: string[], cwd: string) => {
  const r = Bun.spawnSync(cmd, { cwd, env, stdout: "pipe", stderr: "pipe" })
  if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${r.stderr.toString().trim()}`)
}

export const codexTerminal: EnvProgram = {
  title: "WSL の Codex 端末版",
  plugin: "リポジトリの clients/codex の写しをマーケットプレイスとして足した（npm からの導入は確かめていない）",
  humanOpen: ["道具が出した tmux のコマンドを別の端末で打って、画面を開く"],
  humanReopen: "/quit で閉じる。道具がもう一度開いたら、同じ tmux のコマンドを打つ",
  version: () => Bun.spawnSync([program(), "--version"]).stdout.toString().trim(),
  hands: {
    type: (place, text) => typeIn(socketOf(place), text, ready, KNOWN),
    shows: (place, text) => shows(socketOf(place), text),
    quit: async (place, session) => {
      writeFileSync(join(place.dir, "opened"), session)
      await typeIn(socketOf(place), "/quit", ready)
    },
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
  // 別の窓で開くと「This conversation is open in another app」と出る
  holdsCleared: true,
  resume: async (place, session, text) => {
    const other = Bun.spawn(inTmux(join(place.dir, "t2"), place.work, `matomezu run codex resume ${session}`), { cwd: place.work, env, stdio: ["ignore", "ignore", "ignore"] })
    other.unref()
    await typeIn(join(place.dir, "t2"), text, ready, KNOWN)
    return async () => {
      await typeIn(join(place.dir, "t2"), "/quit", ready)
      await other.exited
    }
  },
  prepare: async (place, model): Promise<Launch> => {
    if (!("fake" in model)) throw new Error("本物のモデルは、サインインが要るので道具では流さない（README の「道具の無い環境」）")
    const home = join(place.dir, "codex")
    env = { ...baseEnv(place), CODEX_HOME: home }
    mkdirSync(home, { recursive: true })
    mkdirSync(env.HOME as string, { recursive: true })
    // npm の Codex は node で動く
    symlinkSync(realpathSync(program()), join(place.bin, "codex"))
    symlinkSync(Bun.spawnSync(["node", "-p", "process.execPath"]).stdout.toString().trim(), join(place.bin, "node"))
    writeFileSync(
      join(home, "config.toml"),
      `model = "fake"
model_provider = "fake"
check_for_update_on_startup = false
[model_providers.fake]
name = "fake"
base_url = "${model.fake}"
wire_api = "responses"
[tui]
screen_reader_detection_done = true
[projects."${place.work}"]
trust_level = "trusted"
[plugins."matomezu@matomezu".mcp_servers.matomezu]
default_tools_approval_mode = "approve"
`,
    )
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/codex"), plugin, { recursive: true })
    run(["codex", "plugin", "marketplace", "add", plugin], place.work)
    run(["codex", "plugin", "add", "matomezu@matomezu"], place.work)
    console.log(`画面を開くコマンド: tmux -S ${socketOf(place)} attach`)
    const open = `if [ -e ${place.dir}/opened ]; then exec matomezu run codex resume "$(cat ${place.dir}/opened)"; else exec matomezu run codex; fi`
    return { cmd: inTmux(socketOf(place), place.work, open), env, own: ["HOME", "MATOMEZU_HOME", "CODEX_HOME"] }
  },
}
