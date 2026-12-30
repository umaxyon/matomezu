// Codex の端末版（matomezu run の中）。WSL・Linux だけ。サインインの代わりに、設定の model_providers で偽のモデルにつなぐ
import { cpSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_CODEX ?? Bun.which("codex") ?? "codex"

export const codexTerminal = inTerminal({
  title: "WSL の Codex 端末版",
  plugin: "リポジトリの clients/codex の写しをマーケットプレイスとして足した（npm からの導入は確かめていない）",
  program,
  command: (_, session) => `matomezu run codex${session ? ` resume ${session}` : ""}`,
  ready: screen => /^› /m.test(screen) && screen.includes("? for shortcuts") && !screen.includes("esc to interrupt"),
  quit: "/quit",
  // 初めて動かすフックの承認。中身は、試しのフォルダに写した matomezu のフックだけ
  known: [{ asks: "Hooks need review", label: "Trust all and continue" }],
  // 別の窓で開くと「This conversation is open in another app」と出る
  holdsCleared: true,
  own: ["CODEX_HOME"],
  prepare: (place, url, run) => {
    const home = join(place.dir, "codex")
    mkdirSync(home, { recursive: true })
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
base_url = "${url}"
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
    const env = { CODEX_HOME: home }
    run(["codex", "plugin", "marketplace", "add", plugin], env)
    run(["codex", "plugin", "add", "matomezu@matomezu"], env)
    return env
  },
})
