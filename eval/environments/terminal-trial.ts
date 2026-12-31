// 小さな試し: Windows・Mac・Linux の機械で、Claude Code と Codex の端末の画面が開き、道具が打った文が届き、返事が画面に出るか。
// matomezu は動かさない。偽のモデルにつなぎ、設定は一時フォルダに置く（ふだんの設定・サインインには触らない）
// 使い方: bun eval/environments/terminal-trial.ts <claude か codex> <実行ファイル> <画面の生の出力を残すフォルダ>
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Script, startFake } from "./tool/fake"

const [name, exe, outDir] = process.argv.slice(2)
if ((name !== "claude" && name !== "codex") || !exe || !outDir) throw new Error("terminal-trial.ts <claude か codex> <実行ファイル> <出力のフォルダ>")

const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "matomezu-trial-")))
const work = join(dir, "work")
const config = join(dir, "config")
for (const d of [work, config, outDir]) mkdirSync(d, { recursive: true })

const script = new Script("はなび1234")
const asks: object[] = []
const fake = startFake(script, line => asks.push(line))

// ふだんの環境から渡すのは、起動に要る物だけ
const KEEP = ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "ComSpec", "COMSPEC", "PATHEXT", "TEMP", "TMP", "TMPDIR", "LANG", "ProgramFiles", "ProgramData", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "CLAUDE_CODE_GIT_BASH_PATH"]
const env: Record<string, string> = Object.fromEntries(KEEP.flatMap(k => (process.env[k] ? [[k, process.env[k] as string]] : [])))
Object.assign(env, { HOME: dir, USERPROFILE: dir, APPDATA: join(dir, "roaming"), LOCALAPPDATA: join(dir, "local"), TERM: "xterm-256color" })

let ready: RegExp
if (name === "claude") {
  // 会話のフォルダの名前は、Windows では / で書かれる
  const projects = Object.fromEntries([work, work.replaceAll("\\", "/")].map(w => [w, { hasTrustDialogAccepted: true }]))
  writeFileSync(join(config, ".claude.json"), JSON.stringify({ hasCompletedOnboarding: true, projects }))
  Object.assign(env, {
    CLAUDE_CONFIG_DIR: config,
    ANTHROPIC_BASE_URL: fake.url.replace(/\/v1$/, ""),
    ANTHROPIC_AUTH_TOKEN: "fake",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
  })
  ready = /\? for shortcuts|mode on/
} else {
  writeFileSync(
    join(config, "config.toml"),
    `model = "fake"
model_provider = "fake"
check_for_update_on_startup = false
[model_providers.fake]
name = "fake"
base_url = "${fake.url}"
wire_api = "responses"
[tui]
screen_reader_detection_done = true
[projects.'${work}']
trust_level = "trusted"
`,
  )
  env.CODEX_HOME = config
  ready = /\? for shortcuts/
}

let raw = ""
const decoder = new TextDecoder()
// 画面の字だけにする。空白は、右へ動かす印で書かれることがある
const shown = () =>
  raw
    // biome-ignore lint/suspicious/noControlCharactersInRegex: 端末の印を消す
    .replace(/\x1b\[(\d*)C/g, (_, n) => " ".repeat(Number(n || 1)))
    // biome-ignore lint/suspicious/noControlCharactersInRegex: 端末の印を消す
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b\[[0-9;?<>=]*[ -/]*[@-~]|\x1b[()][A-Z0-9]|\x1b[=>78]/g, "")

// Codex は、何も付けないと裏で動き続ける物を残す
const p = Bun.spawn([exe, ...(name === "codex" ? ["--no-daemon"] : [])], {
  cwd: work,
  env,
  terminal: {
    cols: 140,
    rows: 40,
    data: (terminal, data) => {
      const text = decoder.decode(data, { stream: true })
      raw += text
      // 端末の側が答える問い合わせ（カーソルの位置・端末の種類）
      if (text.includes("\x1b[6n")) terminal.write("\x1b[1;1R")
      if (text.includes("\x1b[c")) terminal.write("\x1b[?62c")
    },
  },
})

const steps: string[] = []
async function until(what: string, ok: () => boolean): Promise<void> {
  const from = performance.now()
  while (!ok()) {
    if (p.exitCode !== null) throw new Error(`${what} の前に終わった（終了コード ${p.exitCode}）`)
    if (performance.now() - from > 60_000) throw new Error(`60 秒のうちに起きなかった: ${what}`)
    await Bun.sleep(200)
  }
  steps.push(`${what}: ${((performance.now() - from) / 1000).toFixed(1)} 秒`)
}
async function type(text: string): Promise<void> {
  for (const c of text) {
    p.terminal?.write(c)
    await Bun.sleep(30)
  }
  await Bun.sleep(500)
  p.terminal?.write("\r")
}

let failed = ""
try {
  await until("文を待つ画面が出る", () => ready.test(shown()))
  await Bun.sleep(2000)
  await type("こんにちは")
  await until("打った文が偽のモデルに届く", () => JSON.stringify(asks).includes("こんにちは"))
  await until("返事が画面に出る", () => shown().includes(script.word))
  await Bun.sleep(2000)
  await type(script.word)
  await until("画面の合言葉を打ち返す", () => script.echoed)
} catch (e) {
  failed = String(e)
}
writeFileSync(join(outDir, `${name}-${process.platform}.raw`), raw)
writeFileSync(join(outDir, `${name}-${process.platform}.txt`), shown())
p.kill()
await p.exited
fake.stop()
try {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 })
} catch (e) {
  console.log(`一時フォルダを消せなかった: ${e}`)
}
console.log([`${name} ${process.platform} ${process.arch}`, ...steps, failed ? `不合格: ${failed}` : "合格"].join("\n"))
if (failed) console.log(shown().slice(-1500))
process.exit(failed ? 1 : 0)
