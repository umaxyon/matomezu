// OpenCode（v2.6.7 で確かめた）のデスクトップ版と端末版
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { OS, STATE, WHERE } from "../tool/place"
import { howToOpen, inWindow, screenOf, shows, typeIn } from "../tool/terminal-window"
import { APP_HOMES, appEnv, baseEnv, type EnvProgram, HOMES, type Launch, type Model, type Place } from "./program"

const DENIED = ["shell", "read", "grep", "glob", "edit", "write", "patch", "webfetch", "websearch", "subagent"]
const OWN = [...HOMES, "MATOMEZU_HOME", "XDG_CONFIG_HOME", "XDG_STATE_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"]

// 端末版の実行ファイル
const terminal = () => process.env.EVAL_OPENCODE ?? join(homedir(), ".opencode/bin/opencode")
// 広げた配布物の中の、起動する物。Linux は AppRun（AppImage）か opt/OpenCode の実行ファイル（deb）
const desktop = () => {
  const dir = process.env.EVAL_OPENCODE_DESKTOP ?? ""
  const found = ["AppRun", "opt/OpenCode/ai.opencode", "opencode-desktop.exe", "OpenCode.app/Contents/MacOS/OpenCode"].map(f => join(dir, f)).find(f => dir && existsSync(f))
  if (!found) throw new Error("EVAL_OPENCODE_DESKTOP に、公式の配布物を広げたフォルダを渡す")
  return found
}

function config(model: Model, plugin: string): object {
  const fake = "fake" in model
  return {
    $schema: "https://opencode.ai/config.json",
    autoupdate: false,
    model: fake ? "fake/fake" : model.real,
    ...(fake
      ? {
          providers: {
            fake: {
              package: "@opencode/ai/providers/openai-compatible",
              settings: { baseURL: model.fake },
              models: { fake: { limit: { context: 60_000, output: 4_000 } } },
            },
          },
        }
      : {}),
    plugins: [pathToFileURL(plugin).href],
    permissions: [
      ...DENIED.map(action => ({ action, resource: "*", effect: "deny" })),
      // 会話のフォルダの上のフォルダ（ふだんのホーム）にある個人のスキルを、モデルに見せない
      { action: "skill", resource: "*", effect: "deny" },
      { action: "skill", resource: "matomezu*", effect: "allow" },
    ],
  }
}

// 空いているポート。設定のフォルダを分けても既定のポートは同じなので、ふだんの OpenCode とぶつからないように決めておく
const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const s = createServer()
    s.once("error", reject)
    s.listen(0, "127.0.0.1", () => {
      const at = s.address()
      s.close(() => (at && typeof at === "object" ? resolve(at.port) : reject(new Error("空いているポートが無い"))))
    })
  })

async function prepare(place: Place, model: Model): Promise<Record<string, string>> {
  const xdg = (name: string) => join(place.dir, "xdg", name)
  const conf = join(xdg("config"), "opencode")
  const base = baseEnv(place)
  for (const d of [conf, xdg("state"), xdg("data"), xdg("cache"), ...HOMES.map(k => base[k] as string)]) mkdirSync(d, { recursive: true })
  const plugin = join(place.dir, "plugin")
  cpSync(join(place.repo, "clients/opencode"), plugin, { recursive: true })
  writeFileSync(join(conf, "opencode.jsonc"), JSON.stringify(config(model, plugin), null, 2))
  // これが無いと、OpenCode は ~/.claude/CLAUDE.md を読む
  writeFileSync(join(conf, "AGENTS.md"), "<!-- 環境の確かめ -->\n")
  writeFileSync(join(conf, "service.json"), JSON.stringify({ port: await freePort() }))
  return {
    ...base,
    XDG_CONFIG_HOME: xdg("config"),
    XDG_STATE_HOME: xdg("state"),
    XDG_DATA_HOME: xdg("data"),
    XDG_CACHE_HOME: xdg("cache"),
    OPENCODE_DISABLE_AUTOUPDATE: "1",
    // 設定のモデルを読む前に会話ができると、無料の本物のモデルが選ばれる
    ...("fake" in model ? { OPENCODE_DISABLE_FREE_MODELS: "1" } : {}),
  }
}

interface Service {
  url: string
  password?: string
}
const service = (place: Place): Service | undefined => {
  const file = join(place.dir, "xdg/state/opencode/service.json")
  if (!existsSync(file)) return undefined
  return JSON.parse(readFileSync(file, "utf8")) as Service
}

async function call(place: Place, method: string, path: string, body?: object): Promise<Response> {
  const s = service(place)
  if (!s) throw new Error("OpenCode のサーバーが動いていない")
  return fetch(`${s.url.replace(/\/$/, "")}${path}`, {
    method,
    headers: { Authorization: `Basic ${btoa(`opencode:${s.password ?? ""}`)}`, "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(20_000),
  })
}

const started = async (place: Place): Promise<boolean> => {
  const s = service(place)
  if (!s) return false
  const { port } = JSON.parse(readFileSync(join(place.dir, "xdg/config/opencode/service.json"), "utf8")) as { port: number }
  if (new URL(s.url).port !== String(port)) throw new Error(`OpenCode のサーバーが、決めたポート ${port} で動いていない: ${s.url}`)
  return call(place, "GET", "/api/session").then(
    r => r.ok,
    () => false,
  )
}

const say = async (place: Place, session: string, text: string): Promise<void> => {
  const res = await call(place, "POST", `/api/session/${session}/prompt`, { text })
  if (!res.ok) throw new Error(`会話に送れなかった: ${res.status} ${(await res.text()).slice(0, 200)}`)
}

const compact = async (place: Place, session: string): Promise<void> => {
  const res = await call(place, "POST", `/api/session/${session}/compact`, {})
  if (!res.ok) throw new Error(`要約を頼めなかった: ${res.status} ${(await res.text()).slice(0, 200)}`)
}

const shared = {
  plugin: "リポジトリの clients/opencode の写しを設定の plugins に書いた（npm からの導入は確かめていない）",
  version: () => Bun.spawnSync([terminal(), "--version"]).stdout.toString().trim(),
  started,
  say,
  compact,
  // コマンドを動かすツールを切って流す
  limits: { outside: ["permit" as const] },
}

// アプリが、裏のサーバーを広げる所（OS ごと）
const UNPACKED = ["xdg/data", "user/Library/Application Support", "user/AppData/Roaming", "user/AppData/Local"]

export const opencodeDesktop: EnvProgram = {
  ...shared,
  title: `${WHERE} の OpenCode デスクトップ版`,
  humanOpen: [
    "「プラグイン「matomezu」を有効にしますか？」と出たら、「有効にする」を押す",
    "プロジェクトのフォルダを選ぶ画面は開かない（WSLg が固まることがある）",
  ],
  window: {
    on: ["linux", "windows", "mac"],
    title: "OpenCode",
    exe: desktop,
    opened: async (s, _, again) => {
      if (!again && OS !== "linux") {
        // 同じ問いの「Enable」→ 入力欄
        const [x, y] = OS === "windows" ? [800, 606] : [673, 539]
        await s.until(x, y, "dark", 120_000)
        await s.clickUntil([[x + 20, y]], 100, 650, "light") // 問いの間は、後ろが暗い
        await s.settled()
        await (OS === "windows" ? s.click(560, 408) : s.click(400, 395))
      } else if (!again) {
        // 「プラグイン「matomezu」を有効にしますか？」の「有効にする」
        await s.until(778, 588, "dark", 120_000)
        await s.click(815, 588)
        await s.settled()
        await s.click(560, 421)
      } else await s.settled()
    },
    // 「バックグラウンドで実行され続けます」の「終了」
    closing: async s => {
      if (OS === "mac") return // 聞かれずに閉じる
      const y = OS === "windows" ? 493 : 475
      await s.until(822, y, "dark")
      await s.click(839, y)
    },
  },
  humanReopen: "アプリの窓を閉じる（「終了」を聞かれたら押す）。道具がもう一度開く",
  // アプリが広げた、裏のサーバーのフォルダの名前（2.6.7-x64-… の形）
  version: place => {
    const dir = UNPACKED.map(d => join(place.dir, d, "rune-opencode.stable/cli")).find(existsSync)
    return (dir ? readdirSync(dir) : []).map(n => /^[\d.]+/.exec(n)?.[0]).find(Boolean) ?? "不明"
  },
  prepare: async (place, model): Promise<Launch> => {
    const env = appEnv(await prepare(place, model))
    const own = [...OWN, ...APP_HOMES.filter(n => !OWN.includes(n))]
    if (OS !== "linux") return { cmd: () => [desktop()], env, own }
    // 画面を描く部品（約 360MB）は、回ごとに取り直さない
    const engine = join(STATE, ".cache/opencode-browser-engine")
    mkdirSync(engine, { recursive: true })
    mkdirSync(join(place.dir, "xdg/state/co.anomaly.opencode"), { recursive: true })
    symlinkSync(engine, join(place.dir, "xdg/state/co.anomaly.opencode/browser-engine"))
    // 画面につなぐための、ふだんと同じ物
    for (const name of ["DISPLAY", "WAYLAND_DISPLAY", "XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS"])
      if (process.env[name]) env[name] = process.env[name]
    const app = desktop()
    return { cmd: () => [app], env: { ...env, ...(app.endsWith("AppRun") ? { APPDIR: dirname(app) } : {}) }, own }
  },
}

const socketOf = (place: Place) => join(place.dir, "t")
// 起動した直後は、モデルを読むまで「No provider selected」と出て、送ると AI の会社を選ぶ画面になる
const ready = (screen: string) => /┃ +Build · (?!No provider)\S/.test(screen)

export const opencodeTerminal: EnvProgram = {
  ...shared,
  hands: {
    type: (place, text) => typeIn(socketOf(place), text, ready),
    shows: (place, text) => shows(socketOf(place), text),
    quit: place => typeIn(socketOf(place), "/exit", ready),
    screen: place => screenOf(socketOf(place)),
  },
  title: "OpenCode 端末版",
  humanOpen: ["道具が出したコマンドを別の端末で打って、画面を開く"],
  humanReopen: "/exit で閉じる。道具がもう一度開いたら、同じコマンドを打つ",
  prepare: async (place, model): Promise<Launch> => {
    const env = await prepare(place, model)
    const socket = socketOf(place)
    console.log(howToOpen(socket))
    let opened = false // 2 度目からは、前の会話を開く
    const cmd = () => {
      const again = opened ? ["-c"] : []
      opened = true
      return inWindow(socket, place.work, [terminal(), ...again])
    }
    return { cmd, env, own: OWN }
  },
}
