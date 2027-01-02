// Antigravity の端末版（matomezu run の中）とデスクトップ版。Google のサインインの代わりに、公式の企業向けの口（Enterprise Gateway）の環境変数で偽のモデルにつなぐ
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { closed } from "../tool/guard"
import { makeKeychain } from "../tool/keychain"
import { entrance, OS, WHERE } from "../tool/place"
import { APP_HOMES, appEnv, baseEnv, type EnvProgram, HOMES, type Launch, type Place, fakeUrl, unpacked } from "./program"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_ANTIGRAVITY ?? Bun.which("agy") ?? "agy"
// 偽のモデルが呼ぶツール。matomezu plugin install antigravity が利用者に訊いて書く許可と同じ形
const TOOLS = ["join", "send_message", "perform", "list_workrooms"]

const GATEWAY = "Enterprise Gateway の形で、Google のサインインは確かめていない"
const gateway = (url: string): Record<string, string> => ({
  AGY_LLM_GATEWAY_URL: new URL(url).origin,
  AGY_LLM_GATEWAY_API_KEY: "fake",
  AGY_LLM_GATEWAY_WIRE_PROTOCOL: "openai",
  AGY_LLM_GATEWAY_MODELS: "fake",
})
// 端末版とデスクトップ版が共に読む設定に、ツールの許可を足す
const allow = (place: Place) => {
  const file = join(place.dir, "user/.gemini/config/config.json")
  const config = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}
  config.userSettings = { ...config.userSettings, globalPermissionGrants: { allow: TOOLS.map(t => `mcp(matomezu_matomezu/${t})`) } }
  writeFileSync(file, JSON.stringify(config, null, 2))
}
let hubVersion = "不明" // 閉じるとハブのファイルが消えるので、起動したときに覚える

export const antigravityTerminal = inTerminal({
  title: "Antigravity 端末版",
  plugin: `リポジトリの clients/antigravity の写しを agy plugin install で入れた（npm からの導入は確かめていない）。${GATEWAY}`,
  program,
  command: (_, session) => ["matomezu", "run", "antigravity", ...(session ? ["--conversation", session] : [])],
  ready: screen => screen.trimEnd().split("\n").at(-1)?.trimStart().startsWith("? for shortcuts") ?? false,
  quit: "/exit",
  permit: { asks: "Run this command?", key: "\r" },
  // matomezu が、端末版の許可待ちに印を付けない
  limits: { unsupported: ["permit"] },
  known: [
    { asks: "Choose your color scheme", key: "\r" },
    // 利用規約の画面。使い捨てのホームでは道具が進めてよいと、ユーザーが決めた
    { asks: "Terms of Service & Data Use", key: "\r" },
    // 会話のフォルダは、道具が作った空のフォルダ
    { asks: "Do you trust the contents of this project?", key: "\r" },
  ],
  own: [],
  prepare: (place, url, run) => {
    entrance(place.bin, "agy", realpathSync(program()))
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/antigravity"), plugin, { recursive: true })
    const env = { ...gateway(url), AGY_CLI_DISABLE_AUTO_UPDATE: "true" }
    run([program(), "plugin", "install", plugin], env)
    allow(place)
    return env
  },
})

// 広げた配布物の中の、起動する物
const desktop = () => unpacked("EVAL_ANTIGRAVITY_DESKTOP", ["antigravity-app", "Antigravity.exe", "Antigravity.app/Contents/MacOS/Antigravity"])
// 会話に文を送るコマンドを持つ、アプリの中のサーバー
const server = () => join(dirname(desktop()), OS === "mac" ? "../Resources" : "resources", "bin", OS === "windows" ? "language_server.exe" : "language_server")

interface Hub {
  httpPort: number
  lsVersion: string
  csrfToken: string
}
// アプリのハブが、つなぐ所と鍵を書くファイル
const daemon = (place: Place) => join(place.dir, "user/.gemini/antigravity/daemon")
const hubOf = (place: Place): Hub | undefined => {
  const dir = daemon(place)
  const name = existsSync(dir) ? readdirSync(dir).find(f => /^hub_\d+\.json$/.test(f)) : undefined
  return name ? (JSON.parse(readFileSync(join(dir, name), "utf8")) as Hub) : undefined
}
const running = (place: Place): Hub => {
  const hub = hubOf(place)
  if (!hub) throw new Error("Antigravity のハブが動いていない")
  return hub
}

// アプリの画面の側の設定の置き場
const data = (place: Place) => join(place.dir, "user", { linux: ".config", windows: "AppData/Roaming", mac: "Library/Application Support" }[OS], "Antigravity")

export const antigravityDesktop: EnvProgram = {
  title: `${WHERE} の Antigravity デスクトップ版`,
  plugin: `リポジトリの clients/antigravity の写しを、matomezu plugin install と同じ置き場に置いた（npm からの導入は確かめていない）。${GATEWAY}`,
  humanOpen: [],
  humanReopen: "アプリの窓を閉じる。道具がもう一度開いたら、一覧のいちばん上の会話を開く",
  window: {
    on: ["linux", "windows", "mac"],
    title: "Antigravity",
    exe: desktop,
    // Mac は、終わらせてよいかを聞く窓を出す。その「Quit」
    closing: async s => {
      if (OS !== "mac") return
      await Bun.sleep(2_000)
      await s.click(571, 408)
    },
    opened: async (s, _, again) => {
      await Bun.sleep(3_000)
      await s.settled()
      // macOS が、機械の道具に近くの機器を探すのを許すかを聞く窓を前に出し、打った字を取る。「許可しない」の所を押しておく（窓が無ければ、何も無い所）
      if (OS === "mac") await s.click(453, 339)
      // 開き直した窓は新しい会話を出すので、一覧のいちばん上の会話を開く
      if (again) {
        await s.click(120, OS === "mac" ? 242 : 217)
        await s.settled()
      }
      await (OS === "mac" ? s.click(600, 619) : s.click(760, 760))
    },
  },
  version: () => hubVersion,
  started: async place => {
    const hub = hubOf(place)
    if (hub) hubVersion = hub.lsVersion
    return hub !== undefined
  },
  say: async (place, session, text) => {
    const hub = running(place)
    const p = Bun.spawn([server(), "agentapi", "send-message", "--", session, text], {
      stdout: "pipe",
      stderr: "pipe",
      timeout: 20_000,
      env: { ...baseEnv(place), ...closed(), ANTIGRAVITY_LS_ADDRESS: `127.0.0.1:${hub.httpPort}`, ANTIGRAVITY_CSRF_TOKEN: hub.csrfToken, ANTIGRAVITY_LS_VERSION: hub.lsVersion },
    })
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited])
    if (code !== 0) throw new Error(`会話に送れなかった: ${(err || out).slice(0, 200)}`)
  },
  // 文字の /compact はただの文になるので、画面のコマンドと同じ項目で送る
  compact: async (place, session) => {
    const hub = running(place)
    const item = { slashCommand: { info: { name: "compact", type: "SLASH_COMMAND_TYPE_SYSTEM" }, argumentValues: {} } }
    const res = await fetch(`http://127.0.0.1:${hub.httpPort}/exa.language_server_pb.LanguageServerService/SendUserCascadeMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Connect-Protocol-Version": "1", "x-codeium-csrf-token": hub.csrfToken },
      body: JSON.stringify({ cascadeId: session, items: [{ item }] }),
      signal: AbortSignal.timeout(20_000),
    })
    if (!res.ok) throw new Error(`要約を頼めなかった: ${res.status} ${(await res.text()).slice(0, 200)}`)
  },
  prepare: async (place, model): Promise<Launch> => {
    const url = fakeUrl(model)
    const env = { ...appEnv(baseEnv(place)), ...gateway(url) }
    for (const k of HOMES) mkdirSync(env[k] as string, { recursive: true })
    if (OS === "mac") makeKeychain(env)
    // 途中で版が変わらないように、自動の更新を止める。Mac では、既定で窓を閉じても裏に残る
    mkdirSync(data(place), { recursive: true })
    writeFileSync(join(data(place), "app_storage.json"), JSON.stringify({ autoCheckForUpdates: "false", runInBackground: "false" }))
    cpSync(join(place.repo, "clients/antigravity"), join(place.dir, "user/.gemini/config/plugins/matomezu"), { recursive: true })
    allow(place)
    const cmd = () => {
      // Windows では、アプリを終えてもハブのファイルが残る。開き直したあとに、前のハブへ送らないように消す
      rmSync(daemon(place), { recursive: true, force: true })
      return [desktop(), ...(OS === "linux" ? ["--no-sandbox", "--disable-gpu"] : [])]
    }
    return { cmd, env, own: [...APP_HOMES, "MATOMEZU_HOME"] }
  },
}
