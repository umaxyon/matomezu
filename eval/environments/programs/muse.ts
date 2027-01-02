// Muse Code の端末版。サインインの代わりに --base-url で偽のモデルにつなぐ
import { cpSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { entrance } from "../tool/place"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_MUSE ?? Bun.which("muse") ?? "muse"
// Windows と Mac の Muse Code は会話の外からの文を受け取らないので、matomezu run の中で開く
const opened = () => (process.platform !== "linux" ? ["matomezu", "run", "muse"] : [program()])
// Windows の Muse Code は、始めに、コマンドを閉じ込めるための Windows のアカウントを作ってよいか聞く。この機械の設定を変えないように、コマンドと書き込みごと切る
const SANDBOX = process.platform === "win32" ? ["--disable-sandbox", "--disable-shell", "--disable-write"] : []
let base = ""

// Mac の Muse Code は、鍵の入れ物（キーチェーン）をホームから探し、無いと「見つかりません」の窓を出して待つ。試しのホームの中に空の物を作る
function makeKeychain(home: string, run: (cmd: string[], add: Record<string, string>) => void): void {
  const file = join(home, "Library/Keychains/eval.keychain-db")
  const password = "eval-only"
  for (const d of ["Library/Keychains", "Library/Preferences"]) mkdirSync(join(home, d), { recursive: true })
  for (const args of [
    ["create-keychain", "-p", password, file],
    ["list-keychains", "-d", "user", "-s", file],
    ["default-keychain", "-d", "user", "-s", file],
    ["set-keychain-settings", file],
    ["unlock-keychain", "-p", password, file],
  ])
    run(["/usr/bin/security", ...args], {})
}

export const museTerminal = inTerminal({
  title: "Muse Code 端末版",
  plugin: "リポジトリの clients/muse の写しを muse plugins install で入れて承認した（npm からの導入は確かめていない）",
  program,
  command: (_, session) =>
    [...opened(), ...(session ? ["resume", session] : []), "--provider", "meta", "--base-url", base, "--model", "fake", "--trust-workspace", "--disable-approval", ...SANDBOX],
  ready: screen => /^\s*[❯›⟩>]/m.test(screen) && !/esc to interrupt|Set up the Windows sandbox/i.test(screen),
  quit: "/exit",
  known: [{ asks: "Colors for your terminal's background", label: "Match my terminal" }],
  // 人の打った文が 1 つも無い会話は「no compactable run is available」と断る
  compact: ["要約の前の一言", "/compact"],
  clear: "/clear",
  own: [],
  prepare: (place, url, run) => {
    base = url
    // matomezu は、PATH の muse で会話に知らせを送る
    entrance(place.bin, "muse", program())
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/muse"), plugin, { recursive: true })
    const env = { META_API_KEY: "fake" }
    if (process.platform === "darwin") makeKeychain(join(place.dir, "user"), run)
    run([program(), "plugins", "install", plugin, "--scope", "user"], env)
    run([program(), "plugins", "approve", "matomezu"], env)
    return env
  },
})
