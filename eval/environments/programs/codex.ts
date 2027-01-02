// Codex の端末版（matomezu run の中）とデスクトップ版（ChatGPT のアプリ。WSL と Windows と Mac）。サインインの代わりに、設定の model_providers で偽のモデルにつなぐ
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { entrance, OS, WHERE } from "../tool/place"
import { closed } from "../tool/guard"
import type { Screen } from "../tool/screen"
import { APP_HOMES, appEnv, baseEnv, type EnvProgram, HOMES, type Launch, type Place, fakeUrl, unpacked } from "./program"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_CODEX ?? Bun.which("codex") ?? "codex"

export const codexTerminal = inTerminal({
  title: "Codex 端末版",
  plugin: "リポジトリの clients/codex の写しをマーケットプレイスとして足した（npm からの導入は確かめていない）",
  program,
  command: (_, session) => ["matomezu", "run", "codex", ...(session ? ["resume", session] : [])],
  ready: screen => /^› /m.test(screen) && screen.includes("? for shortcuts") && !screen.includes("esc to interrupt"),
  quit: "/quit",
  permit: { asks: "Would you like to run the following command?", label: "Yes, proceed" },
  // 初めて動かすフックの承認。中身は、試しのフォルダに写した matomezu のフックだけ
  known: [{ asks: "Hooks need review", label: "Trust all and continue" }],
  // 別の窓で開くと「This conversation is open in another app」と出る
  holdsCleared: true,
  own: ["CODEX_HOME"],
  prepare: (place, url, run) => {
    entrance(place.bin, "codex", realpathSync(program()))
    // npm の Codex は node で動く。Windows と Mac は、node の要らない実行ファイルを渡す
    if (process.platform === "linux") symlinkSync(Bun.spawnSync(["node", "-p", "process.execPath"]).stdout.toString().trim(), join(place.bin, "node"))
    return configure(place, url, process.platform === "win32" ? program() : join(place.bin, "codex"), run)
  },
})

const HOME = "codex" // 試しの場所の中の CODEX_HOME

// 偽のモデルと matomezu のプラグインを、試しの CODEX_HOME に入れる
function configure(place: Place, url: string, exe: string, run: (cmd: string[], env: Record<string, string>) => void): Record<string, string> {
  const home = join(place.dir, HOME)
  mkdirSync(home, { recursive: true })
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
[projects.${JSON.stringify(place.work)}]
trust_level = "trusted"
[plugins."matomezu@matomezu".mcp_servers.matomezu]
default_tools_approval_mode = "approve"
`,
  )
  const plugin = join(place.dir, "plugin")
  cpSync(join(place.repo, "clients/codex"), plugin, { recursive: true })
  const env = { CODEX_HOME: home }
  run([exe, "plugin", "marketplace", "add", plugin], env)
  run([exe, "plugin", "add", "matomezu@matomezu"], env)
  return env
}

const desktop = () => unpacked("EVAL_CODEX_DESKTOP", ["usr/lib/chatgpt/ChatGPT", "ChatGPT", "app/ChatGPT.exe", "ChatGPT.app/Contents/MacOS/ChatGPT"], "/usr/lib/chatgpt")
// アプリの中の codex。Mac の物は、自分の隣を探すシェルの文
const inside = () => join(dirname(desktop()), { linux: "resources/codex", windows: "resources/codex.exe", mac: "../Resources/codex-cli/bin/codex" }[OS])

// アプリの画面の側の置き場
const DATA = { linux: "user/.config/Codex", windows: "user/AppData/Roaming/Codex", mac: "user/Library/Application Support/Codex" }[OS]
const plist = (key: string) =>
  Bun.spawnSync(["/usr/bin/plutil", "-extract", key, "raw", join(dirname(desktop()), "../Info.plist")]).stdout.toString().trim() || "不明"

interface Hook {
  key: string
  pluginId?: string
  currentHash: string
}
// 端末版の「Trust all」と同じ承認を、アプリの Codex の app-server に頼んで設定に書く。承認するのは、試しの場所に写した matomezu のフックだけ
async function trustHooks(place: Place, env: Record<string, string>): Promise<void> {
  const p = Bun.spawn([OS === "windows" ? inside() : join(place.bin, "codex"), "app-server"], { cwd: place.work, env, stdin: "pipe", stdout: "pipe", stderr: "ignore" })
  const lines = p.stdout.pipeThrough(new TextDecoderStream()).getReader()
  let rest = ""
  let id = 0
  // biome-ignore lint/suspicious/noExplicitAny: 製品の JSON
  const ask = async (method: string, params: object): Promise<any> => {
    p.stdin.write(`${JSON.stringify({ id: ++id, method, params })}\n`)
    p.stdin.flush()
    for (;;) {
      const end = rest.indexOf("\n")
      if (end < 0) {
        const { value, done } = await lines.read()
        if (done) throw new Error(`Codex の app-server が ${method} に答えずに終わった`)
        rest += value
        continue
      }
      const answer = JSON.parse(rest.slice(0, end))
      rest = rest.slice(end + 1)
      if (answer.id !== id) continue
      if (answer.error) throw new Error(`${method}: ${answer.error.message}`)
      return answer.result
    }
  }
  const limit = setTimeout(() => p.kill(), 30_000)
  try {
    await ask("initialize", { clientInfo: { name: "matomezu-env", version: "1" } })
    const list = await ask("hooks/list", { cwds: [place.work] })
    const ours = list.data.flatMap((d: { hooks: Hook[] }) => d.hooks).filter((h: Hook) => h.pluginId === "matomezu@matomezu")
    if (ours.length === 0) throw new Error("matomezu のフックが hooks/list に無い")
    const value = Object.fromEntries(ours.map((h: Hook) => [h.key, { trusted_hash: h.currentHash }]))
    await ask("config/batchWrite", { edits: [{ keyPath: "hooks.state", value, mergeStrategy: "upsert" }], reloadUserConfig: true })
  } finally {
    clearTimeout(limit)
    p.kill()
    await p.exited
  }
}

// Mac の窓が出るまで、開き直しを繰り返す。出る前に押すと、壁紙を押したことになり、ほかの窓まで隠れる
async function shownMac(s: Screen) {
  for (let i = 0; ; i++) {
    try {
      return await s.until(250, 600, "light", 5_000)
    } catch (e) {
      if (i === 10) throw e
      await s.arrange?.("ChatGPT", desktop())
    }
  }
}

// Mac の初めの質問。1 枚目に答え、2 枚目の「Skip」で残りを飛ばす。下の 3 つの点の、どれが濃いかで、今の枚を見る
async function answerMac(s: Screen) {
  // macOS が、機械の道具に Codex Computer Use の操作を許すかを聞く窓を前に出し、打った字を取る。「許可しない」の所を押しておく（窓が無ければ、何も無い所）
  const refuse = () => s.click(453, 361)
  await s.clickUntil([[126, 389]], 400, 637, "dark")
  await refuse()
  await s.clickUntil([[512, 637]], 512, 690, "dark")
  await refuse()
  // 「Skip」→ 確かめの窓の「Go to ChatGPT」
  await s.clickUntil([[512, 637]], 432, 403, "dark")
  await s.clickUntil([[636, 403]], 512, 690, "light")
}

// Windows の初めの質問。窓は、道具が寄せたあとに画面（1920×1080）の中央に出し直される。答える順は Mac と同じ
async function answerWindows(s: Screen) {
  await s.until(931, 878, "dark", 120_000)
  await s.settled()
  await s.clickUntil([[574, 494]], 850, 825, "dark")
  await s.clickUntil([[960, 825]], 960, 878, "dark")
  await s.clickUntil([[960, 825]], 890, 549, "dark")
  // 答え終わると、窓は寄せた所に戻る
  await s.clickUntil([[1087, 549]], 300, 600, "light")
}

export const codexDesktop: EnvProgram = {
  title: `${WHERE} の Codex デスクトップ版（ChatGPT のアプリ）`,
  plugin: "リポジトリの clients/codex の写しをマーケットプレイスとして足し、フックを承認した（アプリの画面からの導入と承認は確かめていない）",
  humanOpen: [],
  humanReopen: "アプリの窓を閉じる。道具がもう一度開いたら、前の会話を開く",
  limits: { unsupported: ["clear"] },
  window: {
    on: ["linux", "windows", "mac"],
    title: "ChatGPT",
    exe: desktop,
    stays: true,
    opened: async (s, _, again) => {
      if (OS === "mac") {
        await shownMac(s)
        if (!again) await answerMac(s)
        await s.settled()
        return
      }
      if (!again && OS === "windows") await answerWindows(s)
      else if (!again) {
        // 仕事の種類の 1 つ → 「続ける」。外につながらない回の画面で、つながる回とは配置も言葉も違う
        await s.until(538, 670, "dark", 120_000)
        await s.settled()
        await Bun.sleep(3_000) // 出てすぐは押せない
        await s.click(543, 676)
        await s.clickUntil([[477, 360]], 500, 584, "dark")
        await s.clickUntil([[640, 584]], 500, 584, "light")
      }
      await Bun.sleep(3_000)
      await s.settled()
      // 開き直した窓は新しい会話を出すので、一覧のいちばん上の会話を開く
      if (again) {
        await (OS === "windows" ? s.until(300, 600, "light") : s.until(1264, 18, "light"))
        await s.click(120, 335)
        await s.settled()
      }
      await (OS === "windows" ? s.click(760, 760) : again ? s.click(760, 731) : s.click(700, 366))
    },
    closing: async s => {
      if (OS === "linux") await s.click(1264, 18)
    },
    compact: ["/compact"],
  },
  version: () => {
    if (OS === "mac") return plist("CFBundleShortVersionString")
    // 配布物の目録の、パッケージの版
    if (OS === "windows") return /<Identity [^>]*Version="([^"]+)"/.exec(readFileSync(join(dirname(desktop()), "../AppxManifest.xml"), "utf8"))?.[1] ?? "不明"
    const file = join(dirname(desktop()), "resources/linux-package-metadata.json")
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).version ?? "不明") : "不明"
  },
  started: async place => existsSync(join(place.dir, DATA)),
  prepare: async (place, model): Promise<Launch> => {
    const url = fakeUrl(model)
    if (OS === "linux") symlinkSync(inside(), join(place.bin, "codex"))
    else entrance(place.bin, "codex", inside())
    const env = appEnv(baseEnv(place))
    for (const k of HOMES) mkdirSync(env[k] as string, { recursive: true })
    const own = configure(place, url, OS === "windows" ? inside() : join(place.bin, "codex"), (cmd, more) => {
      const r = Bun.spawnSync(cmd, { cwd: place.work, env: { ...env, ...closed(), ...more }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      if (r.exitCode !== 0) throw new Error(`${cmd.join(" ")}: ${(r.stderr.toString() || r.stdout.toString()).trim()}`)
    })
    await trustHooks(place, { ...env, ...own })
    if (OS !== "linux") return { cmd: () => [desktop()], env: { ...env, ...own }, own: [...APP_HOMES, "MATOMEZU_HOME", "CODEX_HOME"] }
    return { cmd: () => [desktop(), "--no-sandbox", "--disable-gpu"], env: { ...env, ...own }, own: ["HOME", "MATOMEZU_HOME", "CODEX_HOME"] }
  },
}
