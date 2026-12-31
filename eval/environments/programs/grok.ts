// Grok Build の端末版（matomezu run の中）。WSL・Linux だけ。サインインの代わりに、設定の [model.*] で偽のモデルにつなぐ
import { cpSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_GROK ?? Bun.which("grok") ?? "grok"

export const grokTerminal = inTerminal({
  title: "WSL の Grok Build 端末版",
  plugin: "リポジトリの clients/grok の写しを grok plugin install で入れた（npm からの導入は確かめていない）",
  program,
  command: (_, session) => ["matomezu", "run", "grok", "--always-approve", ...(session ? ["--resume", session] : [])],
  ready: screen => /│ ❯/.test(screen) && /─ fake · /.test(screen),
  quit: "/quit",
  // 会話のフォルダは、道具が作った空のフォルダ
  known: [{ asks: "Do you trust the contents of this directory?", key: "y" }],
  // 別の窓で開くと「This session is open in another Grok window」と出る
  holdsCleared: true,
  own: ["GROK_HOME"],
  prepare: (place, url, run) => {
    const home = join(place.dir, "user/.grok")
    mkdirSync(home, { recursive: true })
    symlinkSync(realpathSync(program()), join(place.bin, "grok"))
    writeFileSync(
      join(home, "config.toml"),
      `[models]
default = "fake"
[model.fake]
model = "fake"
name = "fake"
base_url = "${url}"
api_key = "fake"
`,
    )
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/grok"), plugin, { recursive: true })
    const env = { GROK_HOME: home, GROK_DISABLE_AUTOUPDATER: "1", GROK_TELEMETRY_ENABLED: "false" }
    run(["grok", "plugin", "install", "--trust", plugin], env)
    return env
  },
})
