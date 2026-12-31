// Muse Code の端末版。WSL・Linux だけ。サインインの代わりに --base-url で偽のモデルにつなぐ
import { cpSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_MUSE ?? Bun.which("muse") ?? "muse"
let base = ""

export const museTerminal = inTerminal({
  title: "WSL の Muse Code 端末版",
  plugin: "リポジトリの clients/muse の写しを muse plugins install で入れて承認した（npm からの導入は確かめていない）",
  program,
  command: (_, session) =>
    [program(), ...(session ? ["resume", session] : []), "--provider", "meta", "--base-url", base, "--model", "fake", "--trust-workspace", "--disable-approval"],
  ready: screen => /^\s*[❯›⟩>]/m.test(screen) && !/esc to interrupt/i.test(screen),
  quit: "/exit",
  known: [{ asks: "Colors for your terminal's background", label: "Match my terminal" }],
  // 人の打った文が 1 つも無い会話は「no compactable run is available」と断る
  compact: ["要約の前の一言", "/compact"],
  clear: "/clear",
  own: [],
  prepare: (place, url, run) => {
    base = url
    // matomezu は、PATH の muse で会話に知らせを送る
    writeFileSync(join(place.bin, "muse"), `#!/bin/sh\nexec '${program()}' "$@"\n`, { mode: 0o755 })
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/muse"), plugin, { recursive: true })
    const env = { META_API_KEY: "fake" }
    run([program(), "plugins", "install", plugin, "--scope", "user"], env)
    run([program(), "plugins", "approve", "matomezu"], env)
    return env
  },
})
