// Claude Code の端末版と、Claude デスクトップ版の Code タブ。サインインの代わりに、端末版は ANTHROPIC_BASE_URL、デスクトップ版は 3P の設定で偽のモデルにつなぐ
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { OS, WHERE } from "../tool/place"
import { APP_HOMES, appEnv, baseEnv, type EnvProgram, HOMES, type Launch, type Place } from "./program"
import { inTerminal } from "./terminal"

const program = () => process.env.EVAL_CLAUDE ?? Bun.which("claude") ?? "claude"

export const claudeTerminal = inTerminal({
  title: "Claude Code 端末版",
  plugin: "リポジトリの clients/claude-code の写しを --plugin-dir で渡した（マーケットプレイスからの導入は確かめていない）",
  program,
  command: (place, session) =>
    [program(), "--permission-mode", "default", "--plugin-dir", join(place.dir, "plugin"), "--allowedTools", "mcp__plugin_matomezu_matomezu", ...(session ? ["--resume", session] : [])],
  ready: screen => /^❯/m.test(screen) && /\? for shortcuts| mode on/.test(screen) && !screen.includes("esc to interrupt"),
  quit: "/exit",
  permit: { asks: "Do you want to proceed?", label: "Yes" },
  own: ["CLAUDE_CONFIG_DIR"],
  prepare: (place, url) => {
    const config = join(place.dir, "claude")
    mkdirSync(config, { recursive: true })
    // Claude Code はプラグインのフォルダに型のファイルを書くので、写しを渡す
    cpSync(join(place.repo, "clients/claude-code"), join(place.dir, "plugin"), { recursive: true })
    // Windows では、会話のフォルダの名前を / で書く
    const projects = Object.fromEntries([place.work, place.work.replaceAll("\\", "/")].map(w => [w, { hasTrustDialogAccepted: true }]))
    const known = { hasCompletedOnboarding: true, projects }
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

const desktop = () => {
  const dir = process.env.EVAL_CLAUDE_DESKTOP ?? ""
  const found = ["usr/lib/claude-desktop/claude-desktop", "claude-desktop", "lib/net45/claude.exe", "Claude.app/Contents/MacOS/Claude"].map(f => join(dir, f)).find(f => dir && existsSync(f))
  if (!found) throw new Error("EVAL_CLAUDE_DESKTOP に、公式の配布物を広げたフォルダを渡す")
  return found
}
let gateway = "" // 今の通しの、偽のモデルの所
const data = (place: Place) => join(place.dir, "user", { linux: ".config", windows: "AppData/Local", mac: "Library/Application Support" }[OS], "Claude-3p")

// Mac では、ホームを替えるとキーチェーンが無く、作るかを聞く窓で止まる。試しのホームに空の物を作っておく（作ったばかりの物は開いている）
function makeKeychain(env: Record<string, string>): void {
  mkdirSync(join(env.HOME as string, "Library/Keychains"), { recursive: true })
  mkdirSync(join(env.HOME as string, "Library/Preferences"), { recursive: true })
  const at = join(env.HOME as string, "Library/Keychains/matomezu.keychain-db")
  for (const args of [["create-keychain", "-p", "fake", at], ["list-keychains", "-d", "user", "-s", at], ["default-keychain", "-d", "user", "-s", at], ["set-keychain-settings", at]]) {
    const r = Bun.spawnSync(["/usr/bin/security", ...args], { env, stdout: "ignore", stderr: "pipe" })
    if (r.exitCode !== 0) throw new Error(`security ${args[0]}: ${r.stderr}`)
  }
}

// Claude のデスクトップ版の Code。サインインの代わりに、公式の、claude.ai でない推論サーバーにつなぐ設定（Claude-3p の configLibrary）で偽のモデルにつなぐ
export const claudeDesktop: EnvProgram = {
  title: `${WHERE} の Claude デスクトップ版（Code）`,
  plugin: "リポジトリの clients/claude-code の写しを、claude plugin で入れた（公開のマーケットプレイスからの導入は確かめていない）",
  humanOpen: ["Continue を押し、仕事の種類を選び、左上の </> を押す"],
  humanReopen: "アプリの窓を閉じる。道具がもう一度開いたら、左上の </> を押して、前の会話を開く",
  needs: ["downloads.claude.ai"], // アプリが、中で使う Claude Code を取りに行く
  window: {
    title: "Claude",
    exe: desktop,
    opened: async (s, _, again) => {
      if (OS === "mac") {
        if (!again) {
          // 下と同じ順。窓の大きさが違う
          await s.until(380, 396, "dark", 120_000)
          await s.clickUntil([[512, 396]], 380, 396, "light")
          await s.settled()
          // 一覧は上に開く
          await s.clickUntil([[512, 382], [342, 84]], 380, 452, "dark")
          await s.clickUntil([[512, 452]], 380, 452, "light")
        }
        await s.settled()
        await s.click(262, 52)
        await s.settled()
        if (!again) await s.click(656, 385)
        return
      }
      if (!again) {
        // 「続ける」（文の行数で位置が少し動く）→ 仕事の種類の 1 つ目 → 「続ける」
        await s.until(500, 502, "dark", 120_000)
        await s.clickUntil([[640, 502]], 500, 502, "light")
        await s.clickUntil([[640, 437], [510, 482]], 500, 507, "dark")
        await s.clickUntil([[640, 507]], 500, 507, "light")
      }
      await s.settled()
      // 左上の </>
      await s.click(302, 47)
      await s.settled()
      if (!again) await s.click(700, 441)
    },
    // 閉じる知らせでは閉じないので、右上の × を押す
    closing: async s => {
      if (OS === "linux") await s.click(1218, 47)
    },
    // 「常に許可」のキー。ボタンの場所は、左の一覧が開いているかで変わる
    permit: s => s.key("enter", true),
    compact: ["/compact", ""], // 1 回目の Enter は候補を選ぶだけ
  },
  version: place => {
    const file = join(data(place), "config.json")
    return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")).updaterLastSeenVersion ?? "不明") : "不明"
  },
  started: async place => existsSync(join(data(place), "config.json")),
  prepare: async (place, model): Promise<Launch> => {
    if (!("fake" in model)) throw new Error("本物のモデルは、サインインが要るので道具では流さない（README の「道具の無い環境」）")
    const env = appEnv(baseEnv(place))
    // Windows のアプリは、一時フォルダ（TEMP）が無いと、何も書かずに閉じる
    for (const k of HOMES) mkdirSync(env[k] as string, { recursive: true })
    if (OS === "mac") makeKeychain(env)
    const home = env.HOME as string
    const library = join(data(place), "configLibrary")
    for (const d of [library, join(home, ".claude")]) mkdirSync(d, { recursive: true })
    const id = crypto.randomUUID()
    writeFileSync(join(library, "_meta.json"), JSON.stringify({ appliedId: id, entries: [{ id, name: "fake" }] }))
    const provider = {
      inferenceProvider: "gateway",
      inferenceGatewayBaseUrl: model.fake.replace(/\/v1$/, ""),
      inferenceGatewayApiKey: "fake",
      inferenceModels: ["claude-sonnet-5"],
      disableAutoUpdates: true,
    }
    writeFileSync(join(library, `${id}.json`), JSON.stringify(provider))
    // 既定では窓を閉じてもトレイに残る
    writeFileSync(join(data(place), "claude_desktop_config.json"), JSON.stringify({ preferences: { menuBarEnabled: false } }))
    const plugin = join(place.dir, "plugin")
    cpSync(join(place.repo, "clients/claude-code"), plugin, { recursive: true })
    // 既定の自動モードは、利用者に聞かずに判定する。許可の問いを見るために、毎回聞かせる
    const settings = { permissions: { allow: ["mcp__plugin_matomezu_matomezu"], defaultMode: "default", disableAutoMode: "disable" } }
    writeFileSync(join(home, ".claude/settings.json"), JSON.stringify(settings))
    for (const args of [["marketplace", "add", plugin], ["install", "matomezu@matomezu"]]) {
      const r = Bun.spawnSync([program(), "plugin", ...args], { cwd: place.work, env, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      if (r.exitCode !== 0) throw new Error(`claude plugin ${args.join(" ")}: ${(r.stderr.toString() || r.stdout.toString()).trim()}`)
    }
    gateway = provider.inferenceGatewayBaseUrl
    return { cmd: () => [desktop(), ...(OS === "linux" ? ["--no-sandbox", "--disable-gpu"] : [])], env, own: [...APP_HOMES, "MATOMEZU_HOME"] }
  },
  // 窓の一覧に前の会話は出ないので、同じ会話を CLI で開き直して送る
  resume: async (place, session, text) => {
    const projects = join(place.dir, "user/.claude/projects")
    const file = [...new Bun.Glob(`*/${session}.jsonl`).scanSync(projects)][0]
    const cwd = file && /"cwd":("[^"]*")/.exec(readFileSync(join(projects, file), "utf8"))?.[1]
    if (!cwd) throw new Error(`会話の記録が無い: ${session}`)
    const env = { ...baseEnv(place), ANTHROPIC_BASE_URL: gateway, ANTHROPIC_AUTH_TOKEN: "fake", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" }
    const p = Bun.spawn([program(), "-p", "--resume", session, text], { cwd: JSON.parse(cwd), env, stdin: "ignore", stdout: "ignore", stderr: "ignore" })
    return async () => {
      p.kill()
      await p.exited
    }
  },
}
