// opencode のプラグイン（index.ts）の、matomezu を呼ぶ所と会話に当てる所（opencode が貸すモジュールを読まないので、テストから読める）
import { execFile, spawn } from "node:child_process"
import { accessSync, constants, existsSync } from "node:fs"
import { delimiter, dirname, isAbsolute, join } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import { newClears, type Offer } from "./clear"
import { CLEARABLE_CHECK, CLEARABLE_RESEND, clearableOf, onClearable } from "./clearable"
import { EXECUTION_ENDED, SUCCEEDED } from "./names"
import { newSeen, offscreenOf, type Seen } from "./offscreen"
import { newReplaced, type Replaced, replacesOf } from "./replaced"

// 起こす知らせの印（clients/opencode/server の WakeMetadata と同じ。Go のテストが見張る）
const WAKE_KEY = "matomezu"
const WAKE_VALUE = "wake"

// AI に足す文を入れる、会話の文脈の項目の名前: ターンごとの文（足す文が無いターンに消す）と、参加を伝える文（ターンごとには消さず、新しい物で置き換える。
// opencode は項目を消すと「無視せよ」と会話に足し、会話のコンパクトのあとは、そのときの項目を会話の頭に移す）
const ENTRY_KEY = "matomezu"
const JOINED_KEY = "matomezu-joined"

// matomezu を動かすときに、このプラグインのフォルダを入れる環境変数（matomezu はその package.json の版と自分の版を比べる）と、
// opencode からこのプラグインを外すコマンド（clients/opencode/program の PluginRootEnv・Remove と同じ。Go のテストが見張る）
const PLUGIN_ROOT_ENV = "MATOMEZU_OPENCODE_PLUGIN_ROOT"
const REMOVE = "opencode plugin remove matomezu-opencode"

// opencode のサーバーを立て直すために利用者がする操作（clients/opencode/program の RestartFix と同じ）
const RESTART_FIX =
  "run `opencode service restart` in a terminal (closing and opening opencode's screen is not enough; a reply in progress is interrupted, and goes on after the restart)."
const pluginRoot = dirname(fileURLToPath(import.meta.url))

// 会話のクリアを受け取れると見張りに伝える環境変数（clients/opencode/program の ClearEnv と同じ）
const CLEAR_ENV = "MATOMEZU_OPENCODE_CLEAR"

// クリアできる会話の集まりを送ると見張りに伝える環境変数（clients/opencode/program の ClearableEnv と同じ）
const CLEARABLE_ENV = "MATOMEZU_OPENCODE_CLEARABLE"

// 前の見張りが終わった訳を、次の見張りに伝える環境変数（clients/opencode/program の WatchEndedEnv と同じ。見張りがログに残す）
const WATCH_ENDED_ENV = "MATOMEZU_OPENCODE_WATCH_ENDED"

// 答えを待つコマンドの起動のしかた: 待つ上限（ターンの始まりを止め続けない）。opencode のサーバーはコンソールを持たないので、
// windowsHide が無いと、Windows では動かすたびに空のコンソールの窓が開く
const COMMAND = { timeout: 10_000, windowsHide: true }

// 終わった watch を立て直すまで待つ間（続けて終わるたびに倍にする）と、立て直したあと動き続けたと見る長さ
const RESTART_FIRST = 1_000
export const RESTART_MAX = 60_000
export const WATCH_STEADY = 60_000

// 終わった訳のために持っておく、watch の標準エラーの末尾の字数（Go が落ちたときのスタックが収まる）
const STDERR_KEEP = 16_000

// 使う matomezu: 実行ファイルと、開発の常駐のとき（matomezu のリポジトリ）はそのリポジトリの根と保管庫フォルダ
export type Matomezu = { bin: string; root?: string; home?: string }

export const ignore = () => {}

// opencode のサーバーのプロセスに 1 つの、matomezu ごとの watch
type Watch = {
  // 動いている watch（終わって、立て直すのを待つ間は無い）と、起こした時刻
  child?: WatchChild
  startedAt: number
  users: number
  clears: ReturnType<typeof newClears>
  // クリアできる会話の集まりを送り直すタイマーと、今の child に最後に送った行と時刻
  clearable: { timer: ReturnType<typeof setInterval>; line: string; at: number }
  restart: Restart
}

// Restart は、watch の立て直し: 前に待った間 wait（0 はまだ終わっていない）・待っているタイマー・最後に終わった訳・次の watch がログに残す文・続かないと伝えた会話
type Restart = {
  wait: number
  timer?: ReturnType<typeof setTimeout>
  why: () => string
  log?: () => string
  told: Set<string>
}
const newRestart = (): Restart => ({ wait: 0, why: () => "", told: new Set() })
const watchKey = (m: Matomezu) => `${m.bin}\n${m.home ?? ""}`
export const clearsOf = (m: Matomezu) => watches().get(watchKey(m))?.clears
const watches = shared<Watch>("watches")

// shared は、opencode のサーバーのプロセスに 1 つの表 name（フォルダごとの setup は、モジュールを読み直すので globalThis に持つ）
function shared<T>(name: string) {
  const key = Symbol.for(`matomezu.opencode.${name}`)
  return (): Map<string, T> => {
    const g = globalThis as { [key: symbol]: Map<string, T> | undefined }
    g[key] ??= new Map()
    return g[key]
  }
}

// 会話ごとの、親を持つか（親は変わらないので、一度聞いたら覚える）と、最後に知らせたモデル
const children = shared<boolean>("children")
const models = shared<string>("models")

const executable = (path: string) => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

// 立てた watch のうち、使う所
export type WatchChild = {
  stdin?: NodeJS.WritableStream | null
  stdout?: NodeJS.ReadableStream | null
  kill(): unknown
}

// Ran は、matomezu を動かした答え: 標準出力 out（失敗・時間切れは空）と、0 でない値で終わったときの訳 failed（標準エラーの最初の行。
// 時間切れと、起動できなかったときは無い）
export type Ran = { out: string; failed?: string }

// matomezu を動かす口: run は引数 args・標準入力 input で動かして答えを返し、spawn は立てたままにして、終わったら（起動できなかったときも）
// ended を 1 度だけ呼ぶ。why は終わった訳。log は、前の watch が終わった訳（あれば、立てた watch がログに残す）
export type Processes = {
  run(m: Matomezu, args: string[], input?: string): Promise<Ran>
  spawn(m: Matomezu, args: string[], ended: (why: () => string) => void, log?: string): WatchChild
}

// lastOutput は、標準エラーの末尾 tail から、終わった訳になる 1 行を選ぶ（Go が落ちたときは、スタックの前の行。無ければ最後の行）
const lastOutput = (tail: string) => {
  const lines = tail.split("\n").flatMap(line => line.trim() || [])
  return (lines.filter(line => /^(panic:|fatal error:|Exception 0x)/.test(line)).at(-1) ?? lines.at(-1) ?? "").slice(
    0,
    200,
  )
}

export const processes: Processes = {
  run: (m, args, input = "") =>
    new Promise<Ran>(resolve => {
      const child = execFile(m.bin, args, { ...COMMAND, env: envOf(m) }, (err, stdout, stderr) => {
        if (!err) return resolve({ out: String(stdout) })
        if (typeof err.code !== "number" || err.killed) return resolve({ out: "" })
        resolve({ out: "", failed: String(stderr).trim().split("\n")[0] || `exit status ${err.code}` })
      })
      child.stdin?.on("error", ignore)
      child.stdin?.end(input)
    }),
  spawn: (m, args, ended, log) => {
    try {
      const child = spawn(m.bin, args, {
        env: { ...envOf(m), [CLEAR_ENV]: "1", [CLEARABLE_ENV]: "1", ...(log && { [WATCH_ENDED_ENV]: log }) },
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      })
      // 標準エラーは exit のあとにも届くので、訳は聞かれたときに組む
      let tail = ""
      child.stderr.setEncoding("utf8").on("data", (text: string) => {
        tail = (tail + text).slice(-STDERR_KEEP)
      })
      child.on("exit", (code, signal) =>
        ended(() => {
          const last = lastOutput(tail)
          return (signal ? `signal ${signal}` : `exit status ${code}`) + (last && `; last output: ${last}`)
        }),
      )
      // 起動できなかったときは exit が来ない（止められなかったときの error では、まだ動いている）
      child.on("error", err => {
        if (child.pid === undefined) ended(() => err.message)
      })
      return child
    } catch (err) {
      queueMicrotask(() => ended(() => String(err)))
      return { kill: ignore }
    }
  },
}

export const envOf = (m: Matomezu): NodeJS.ProcessEnv => ({
  ...process.env,
  [PLUGIN_ROOT_ENV]: pluginRoot,
  ...(m.home ? { MATOMEZU_HOME: m.home } : {}),
})

// binName は、matomezu の実行ファイルの名前（Windows は .exe が付く）
const binName = (platform: string) => (platform === "win32" ? "matomezu.exe" : "matomezu")

// Missing は、PATH に matomezu の入口はあるが、動かせる本体が分からないこと: AI に伝える文（tellMissing）
type Missing = { missing: string }

// PathLook は、PATH から matomezu を探すときに読む物（テストが差し替える）: OS、PATH、動かせるファイルか、
// npm の Windows の入口 matomezu.cmd に本体の場所を聞く（matomezu opencode executable の答え。聞けなければ空）
type PathLook = {
  platform: string
  path: string
  executable(path: string): boolean
  ask(cmd: string): Promise<string>
}

// askCmd は、npm の Windows の入口 cmd に、本体の実行ファイルの場所を聞く（Node は .cmd をシェル無しで動かせないので、cmd.exe を通す）。
// 名前だけで起動すると、Windows では今のフォルダ（利用者のプロジェクト）の物が先に動くので、場所で起動する（gitProgram も）。
// 入口が名前で起動する node も、cmd.exe が今のフォルダから探さないようにする
const askCmd = (cmd: string) =>
  new Promise<string>(resolve => {
    execFile(
      join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"),
      ["/d", "/s", "/c", `""${cmd}" opencode executable"`],
      {
        ...COMMAND,
        env: { ...process.env, NoDefaultCurrentDirectoryInExePath: "1" },
        windowsVerbatimArguments: true,
      },
      (err, stdout) => resolve(err ? "" : String(stdout).trim()),
    )
  })

const pathLook: PathLook = { platform: process.platform, path: process.env.PATH ?? "", executable, ask: askCmd }

// 聞いた本体の場所（入口ごと。聞けなかった答えも残す。プロセスの中で 1 度だけ聞き、フォルダごとの setup で聞き直さない。matomezu を直したら opencode を起動し直す）
const asked = shared<string>("asked")

// missingText は、PATH の入口 cmd から本体の場所を聞けなかったときに AI に伝える文
const missingText = (cmd: string) =>
  `matomezu: the matomezu plugin of opencode found ${cmd} but could not find the matomezu program behind it (that matomezu may be older than the plugin), so matomezu's features do not work in opencode. Tell the user, in the user's language, what happened and how to fix it: update matomezu the way it was installed (with npm: npm.cmd i -g matomezu), then ${RESTART_FIX}`

// onPath は、PATH の matomezu。Windows で実行ファイルが無く、npm の入口 matomezu.cmd があれば、それに本体の場所を 1 度だけ聞き、以後は本体を直に呼ぶ
// （聞けなければ Missing）。どれも無ければ undefined
export const onPath = async (look: PathLook = pathLook): Promise<Matomezu | Missing | undefined> => {
  const dirs = look.path.split(delimiter).filter(dir => dir !== "")
  for (const dir of dirs) {
    if (look.executable(join(dir, binName(look.platform)))) return { bin: join(dir, binName(look.platform)) }
  }
  if (look.platform !== "win32") return undefined
  for (const dir of dirs) {
    const cmd = join(dir, "matomezu.cmd")
    if (!look.executable(cmd)) continue
    const bin = asked().get(cmd) ?? (await look.ask(cmd))
    asked().set(cmd, bin)
    if (bin === "" || !look.executable(bin)) return { missing: missingText(cmd) }
    return { bin }
  }
  return undefined
}

// gitProgram は、起動する git。Windows では PATH の git.exe の場所（無ければ undefined）
const gitProgram = () =>
  process.platform === "win32"
    ? (process.env.PATH ?? "")
        .split(delimiter)
        .flatMap(dir => (isAbsolute(dir) ? join(dir, "git.exe") : []))
        .find(executable)
    : "git"

// findMatomezu は、フォルダ directory で呼ぶ matomezu。directory が matomezu のリポジトリ（git の共通のフォルダの隣に開発の常駐 .dev-home がある）なら、
// その常駐（MATOMEZU_HOME も合わせる）。そうでなければ PATH の matomezu（onPath）。どちらも無ければ undefined
export const findMatomezu = (directory: string) =>
  new Promise<Matomezu | Missing | undefined>(resolve => {
    const git = gitProgram()
    if (git === undefined) return resolve(onPath())
    execFile(
      git,
      ["-C", directory, "rev-parse", "--path-format=absolute", "--git-common-dir"],
      COMMAND,
      (err, stdout) => {
        const common = err ? "" : String(stdout).trim()
        if (common !== "") {
          const home = join(dirname(common), ".dev-home")
          const bin = join(home, binName(process.platform))
          if (executable(bin)) return resolve({ bin, root: dirname(common), home })
        }
        resolve(onPath())
      },
    )
  })

// tellMissing は、利用者の発言で始まったターン e に、matomezu が動かない訳 m を AI に伝える文として、その会話の文脈の項目に入れる
export const tellMissing = async (session: SessionApi, m: Missing, e: PromptEvent) => {
  if (await isChild(session, e.sessionID)) return
  await session.instructions.entry.put({ sessionID: e.sessionID, key: ENTRY_KEY, value: m.missing })
}

// newWatch は、まだ起こしていない watch
const newWatch = (): Watch => {
  const timer = setInterval(() => sendClearable(w), CLEARABLE_CHECK)
  timer.unref()
  const w: Watch = {
    startedAt: 0,
    users: 0,
    clears: newClears((session, result) => w.child?.stdin?.write(`${JSON.stringify({ session, result })}\n`)),
    clearable: { timer, line: "", at: 0 },
    restart: newRestart(),
  }
  return w
}

// steady は、時点 now に、watch w が WATCH_STEADY 以上動き続けているか
const steady = (w: Watch, now: number) => w.child !== undefined && now - w.startedAt >= WATCH_STEADY

// launch は、matomezu m の watch w を起こす。使う間に終わったら、間をおいて立て直す（続けて終わるたびに間を延ばし、諦めない）。
// 止めたか入れ替わった watch の終わりは、表と child が別の物なので何もしない。立て直すかを終わりの値では決めない（0 でも opencode のサーバーは動いている）
const launch = (m: Matomezu, w: Watch, p: Processes) => {
  clearTimeout(w.restart.timer)
  const log = w.restart.log?.()
  w.restart.log = undefined
  const ended = (why: () => string) => {
    if (watches().get(watchKey(m)) !== w || w.child !== child) return
    const now = Date.now()
    if (steady(w, now)) w.restart = newRestart()
    w.child = undefined
    const { restart } = w
    const ran = now - w.startedAt
    restart.why = why
    // 間が上限まで延びたあとも続けて終わる分は、ログを増やさない
    if (restart.wait < RESTART_MAX) restart.log = () => `ran ${ran}ms: ${why()}`
    restart.wait = restart.wait === 0 ? RESTART_FIRST : Math.min(restart.wait * 2, RESTART_MAX)
    restart.timer = setTimeout(() => launch(m, w, p), restart.wait)
    restart.timer.unref()
  }
  const child = p.spawn(m, ["opencode", "watch", "--host", String(process.pid)], ended, log)
  w.child = child
  w.startedAt = Date.now()
  child.stdin?.on("error", ignore)
  if (child.stdout) createInterface({ input: child.stdout }).on("line", w.clears.receive)
  w.clearable.line = clearableLine([])
  w.clearable.at = 0
  sendClearable(w)
}

// startWatch は、matomezu m の watch を（動いていなければ）起こし、使う数を 1 つ増やす。返す関数で 1 つ減らし、0 になったら止める
export const startWatch = (m: Matomezu, p: Processes = processes) => {
  const key = watchKey(m)
  const all = watches()
  const w = all.get(key) ?? newWatch()
  all.set(key, w)
  if (w.child === undefined) launch(m, w, p)
  w.users++
  let released = false
  return () => {
    if (released) return
    released = true
    w.users--
    if (w.users > 0) return
    all.delete(key)
    clearInterval(w.clearable.timer)
    clearTimeout(w.restart.timer)
    w.child?.kill()
  }
}

// unsteady は、matomezu m の watch を立て直す間が上限まで延びても続かないときの、立て直しの様子（続いていれば undefined）
const unsteady = (m: Matomezu) => {
  const w = watches().get(watchKey(m))
  return w && w.restart.wait >= RESTART_MAX && !steady(w, Date.now()) ? w.restart : undefined
}

// clearables は、サーバーのプロセスに 1 つの、会話ごとの、画面がクリアを引き受けられると最後に知らせた時刻（clearable.ts）
const clearables = shared<number>("clearable")

// noteClearable は、画面が会話 sessions のクリアを引き受けられると知らせた。集まりが変われば、使っている matomezu の全部にすぐ送る
export const noteClearable = (sessions: readonly string[], now = Date.now()) => {
  onClearable(clearables(), sessions, now)
  for (const w of watches().values()) sendClearable(w, now)
}

const clearableLine = (clearable: string[]) => JSON.stringify({ clearable })

// sendClearable は、時点 now にクリアできる会話の集まりを、前に送った物から変わったか、空でなく CLEARABLE_RESEND を過ぎていれば watch に送る
const sendClearable = (w: Watch, now = Date.now()) => {
  const sessions = clearableOf(clearables(), now)
  const line = clearableLine(sessions)
  if (line === w.clearable.line && (sessions.length === 0 || now - w.clearable.at < CLEARABLE_RESEND)) return
  w.clearable.line = line
  w.clearable.at = now
  w.child?.stdin?.write(`${line}\n`)
}

// failedText は、matomezu m が部品の行 args を、訳 failed で動かせなかったときに AI に伝える文。この部品の行を読めない matomezu は、
// フックの失敗を 0 で終えて自分で伝える（cmd/matomezu の partFailed）。0 でない値で終わるのは、それより古い matomezu か、落ちた matomezu。
// ほかの行（model など）の失敗は伝えない: 同じ matomezu で、次のターンの始まりの hook prompt が失敗して伝わる。watch だけが続かないことは、
// hook prompt の --watch-failed で matomezu が伝える
export const failedText = (m: Matomezu, args: string[], failed: string) => {
  const update =
    m.root === undefined
      ? "update that matomezu the way it was installed"
      : "build that matomezu again from its repository"
  return `matomezu: the matomezu plugin of opencode could not run \`matomezu ${args.join(" ")}\` with ${m.bin} (${failed}), so matomezu does not work in this conversation (that matomezu may be older than the plugin). Tell the user, in the user's language, what happened and how to fix it: ${update}, or remove the plugin (\`${REMOVE}\`, with @ and the version added when the plugins in opencode's settings name one), then ${RESTART_FIX}`
}

// TalkedAnswer は、matomezu opencode hook prompt --joined=split の答え（matomezu talked --format split と同じ形）と、matomezu opencode hook compacted の答え
// （joined は参加を伝える文、joinedState は会話に参加者が結ばれているか: none なら持っている参加を伝える文を捨てる）
type TalkedAnswer = { message?: string; forAi?: string; sessionTitle?: string; joined?: string; joinedState?: string }

const readAnswer = (out: string): TalkedAnswer => {
  try {
    return out.trim() === "" ? {} : (JSON.parse(out) as TalkedAnswer)
  } catch {
    return {}
  }
}

// opencode のプラグインの setup が受け取る物のうち、使う所
export type PromptEvent = { sessionID: string; prompt?: { text?: string }; metadata?: Record<string, unknown> }
type ContextMessage = {
  id?: string
  role?: string
  content?: { type?: string; text?: string }[]
  metadata?: Record<string, unknown>
}
export type ContextEvent = {
  sessionID: string
  model?: { id?: string; providerID?: string; variant?: string } // variant は effort（high など。選んでいなければ NO_VARIANT）
  messages?: ContextMessage[]
}
export type SessionApi = {
  hook(name: "prompt", fn: (e: PromptEvent) => Promise<void>): Promise<unknown>
  hook(name: "context", fn: (e: ContextEvent) => Promise<void>): Promise<unknown>
  hook(name: "compaction", fn: (e: { sessionID: string }) => Promise<void>): Promise<unknown>
  get(input: { sessionID: string }): Promise<{ parentID?: string; tokens?: { input?: number } } | undefined>
  update(input: { sessionID: string; title: string }): Promise<unknown>
  instructions: {
    entry: {
      put(input: { sessionID: string; key: string; value: string }): Promise<unknown>
      remove(input: { sessionID: string; key: string }): Promise<unknown>
    }
  }
}
// 参加前にも使えるよう、プラグインが読み込まれた時点で登録する。
export const openSkill = {
  id: "matomezu-open",
  name: "matomezu-open",
  path: "skill://matomezu-open/SKILL.md",
  description:
    "Open the matomezu screen in the default browser only when the user explicitly asks to open matomezu, even before joining a workroom.",
  content: `1. Treat the user invoking this skill by name alone (@matomezu-open) as an explicit request to open matomezu. Proceed directly to step 2 without asking for clarification. Otherwise, only open matomezu when the user explicitly asks to open it. Do not open it for a mere mention, a question about matomezu, a join request, or a notification.
2. Run only \`matomezu open\` in the terminal. Do not append arguments or other commands. Follow the app's permission prompts. If sandbox restrictions block the command, request permission to run it outside the sandbox once if supported. Stop if permission is denied.
3. On success, say that matomezu asked the default browser to open. On failure, explain the reason in the user's language. Never show or retrieve a screen URL or access code.`,
}

export type McpServer = { type: "local"; command: string[]; environment?: Record<string, string> }

// say は、会話 sessionID を開いている TUI に、利用者に見せる文 message を渡す
export type Say = (sessionID: string, message: string) => Promise<unknown>

// mcpServer は、matomezu m の MCP の起動のしかた。開発の常駐なら、開発の画面を配る web/dist（あれば）と開発の保管庫を渡す（ポートは保管庫が決める）。
// 起こす知らせを渡すコマンド（-- opencode deliver）は付けない: 同じプロセスの watch が渡し、MCP はフォルダごとに立つので、付けると watch が増える
export const mcpServer = (m: Matomezu): McpServer => {
  if (m.root === undefined) return { type: "local", command: [m.bin, "opencode", "mcp"] }
  const web = join(m.root, "web", "dist")
  const command = [m.bin, "opencode", "mcp", ...(existsSync(web) ? ["--web", web] : [])]
  return { type: "local", command, environment: m.home ? { MATOMEZU_HOME: m.home } : {} }
}

// addUpdates は、文 texts を、このモデルの呼び出し e の会話の終わりに、文脈の項目の変わりと同じく会話の中の system のメッセージで足す（モデルに合わせた形には opencode が直す）。
// 足した物は会話に残らない。会話より前の system の文には足さない: 出し入れのたびに、モデルのサーバーが会話を全部読み直す。
// 最後の物が入力なら、opencode と同じくその前に置く（あとに置くと、入力の中の「利用者の頼み」の印を、AI が文に打ち消された物と読むことがある）
export const addUpdates = (e: ContextEvent, texts: string[]) => {
  if (texts.length === 0 || e.messages === undefined) return
  const last = e.messages.at(-1)
  // 会話のコンパクトの要約（keepID を持つ）は、入力ではない
  const input = last?.role === "user" && last.metadata?.keepID === undefined
  const at = input ? -1 : e.messages.length
  e.messages.splice(at, 0, { role: "system", content: [{ type: "text", text: texts.join("\n") }] })
}

// textsOf は、fn の返す文の並び（投げたら空。opencode のターンを止めない）
export const textsOf = (fn: () => Promise<string[]>) => fn().catch((): string[] => [])

// quietly は、fn を行い、投げた物を捨てる（opencode のターンを止めない）
export const quietly = (fn: () => unknown) => Promise.resolve().then(fn).then(ignore, ignore)

// isChild は、会話 sessionID が親を持つ（サブエージェントの会話）か。聞けなければ持たないとする
const isChild = async (session: SessionApi, sessionID: string) => {
  const known = children().get(sessionID)
  if (known !== undefined) return known
  const info = await session.get({ sessionID }).catch(() => undefined)
  const child = info?.parentID !== undefined && info.parentID !== ""
  if (info !== undefined) children().set(sessionID, child)
  return child
}

// Turn は、matomezu に知らせるターンの始まり: 会話・始めた入力・起こす知らせで始まったか・置き換えた前の会話（replaced.ts）
type Turn = { sessionID: string; prompt: string; woken: boolean; replaces?: string }

// ask は、matomezu m に args を行わせ、答えを読む（失敗したら、その訳を AI に足す文にする）
const ask = async (m: Matomezu, args: string[], input: object, p: Processes): Promise<TalkedAnswer> => {
  const ran = await p.run(m, args, JSON.stringify(input))
  return ran.failed === undefined ? readAnswer(ran.out) : { forAi: failedText(m, args, ran.failed) }
}

// applyEntries は、答え answer を会話 sessionID の文脈の項目に入れ、このモデルの呼び出しに足す文を返す（項目は次の段から効く）。
// ターンの始まり（turnStart）なら、足す文が無いときにターンごとの項目を消し、前のターンの文を見せ続けない。
// 参加を伝える文は置き換え、会話に参加者が結ばれていなければ消す
const applyEntries = async (session: SessionApi, sessionID: string, answer: TalkedAnswer, turnStart: boolean) => {
  const { entry } = session.instructions
  const turn = { sessionID, key: ENTRY_KEY }
  const joined = { sessionID, key: JOINED_KEY }
  if (answer.forAi) await quietly(() => entry.put({ ...turn, value: answer.forAi ?? "" }))
  else if (turnStart) await quietly(() => entry.remove(turn))
  if (answer.joined) await quietly(() => entry.put({ ...joined, value: answer.joined ?? "" }))
  else if (answer.joinedState === JOINED_NONE) await quietly(() => entry.remove(joined))
  return [answer.joined, answer.forAi].filter((text): text is string => !!text)
}

// JOINED_NONE は、答えの joinedState の、会話に参加者が結ばれていない値（aiwire.JoinedNone と同じ）
const JOINED_NONE = "none"

// answerTurn は、ターンの始まり turn を matomezu m に知らせ、答えを会話に当てて（文脈の項目・題名・利用者に見せる文）、このモデルの呼び出しに足す文と参加の有無を返す
const answerTurn = async (session: SessionApi, m: Matomezu, say: Say, turn: Turn, p: Processes) => {
  // 常駐は起動し直すとモデルを忘れることがあるので、ターンごとに 1 度は sendModel に送らせる
  models().delete(turn.sessionID)
  // 前のターンの終わりがあとから届くと、常駐がこのターンを終わったと見るので、送り終えていなければ待つ
  await turnEnds().get(turn.sessionID)
  // 待つアノテーションは matomezu が添える。--host は渡さない（matomezu opencode hook prompt）
  const args = ["opencode", "hook", "prompt"]
  if (turn.woken) args.push("--woken")
  if (turn.replaces) args.push(`--replaces=${turn.replaces}`)
  // watch が続かないことは、利用者の発言のターンに、続くようになるまで会話ごとに 1 度だけ伝える（matomezu は、参加者が結ばれた会話でだけ伝える）
  const restart = turn.woken ? undefined : unsteady(m)
  const stopped = restart?.told.has(turn.sessionID) ? undefined : restart
  if (stopped) args.push(`--watch-failed=${stopped.why()}`)
  args.push("--joined=split")
  const answer = await ask(m, args, { session_id: turn.sessionID, prompt: turn.prompt }, p)
  const held = answer.joinedState === "held"
  // --watch-failed を読めない古い matomezu は、代わりに、更新が要ることを自分で伝える
  if (held) stopped?.told.add(turn.sessionID)
  const texts = await applyEntries(session, turn.sessionID, answer, true)
  const title = answer.sessionTitle
  if (title) await quietly(() => session.update({ sessionID: turn.sessionID, title }))
  const message = answer.message
  if (message) await quietly(() => say(turn.sessionID, message))
  return { texts, held }
}

const marked = (metadata: Record<string, unknown> | undefined) => metadata?.[WAKE_KEY] === WAKE_VALUE

// replaced は、サーバーのプロセスに 1 つの、TUI が離れた会話の控え（replaced.ts）
const replacedTable = shared<Replaced>("replaced")
export const replaced = () => {
  const table = replacedTable()
  const r = table.get("") ?? newReplaced()
  table.set("", r)
  return r
}

// seen は、サーバーのプロセスに 1 つの、会話ごとの最後に見た時刻（offscreen.ts）
const seenTable = shared<Seen>("seen")
export const seen = () => {
  const table = seenTable()
  const s = table.get("") ?? newSeen()
  table.set("", s)
  return s
}

// OFFSCREEN_CHECK は、出ていない会話の集まりが変わったかを見る間隔。OFFSCREEN_RESEND は、変わらなくても送り直す間隔（matomezu は 45 秒送られなければ忘れる）
const OFFSCREEN_CHECK = 5_000
const OFFSCREEN_RESEND = 15_000

// Sender は、出ていない会話の集まりを送る matomezu ごとの控え: 使っているフォルダの数と、最後に送った集まりと時刻
type Sender = { m: Matomezu; users: number; sent?: string; at: number }
const senders = shared<Sender>("offscreen")
const offscreenTimer = Symbol.for("matomezu.opencode.offscreen-timer")

// sendOffscreen は、時点 now の出ていない会話の集まりを、変わったか、空でなく OFFSCREEN_RESEND を過ぎた matomezu に送る
// （matomezu opencode hook offscreen。古い matomezu が断っても伝えない: 何もしないで済み、ターンの始まりの hook prompt が部品の食い違いを伝える）
export const sendOffscreen = (s: Seen, p: Processes = processes, now = Date.now()) => {
  const sessions = offscreenOf(s, now)
  const text = JSON.stringify({ sessions })
  for (const w of senders().values()) {
    const changed = (w.sent ?? JSON.stringify({ sessions: [] })) !== text
    if (!changed && (sessions.length === 0 || now - w.at < OFFSCREEN_RESEND)) continue
    w.sent = text
    w.at = now
    void quietly(() => p.run(w.m, ["opencode", "hook", "offscreen", `--host=${process.pid}`], text))
  }
}

// startOffscreen は、matomezu m に出ていない会話の集まりを送り始める（使う数を 1 つ増やす。サーバーのプロセスに 1 つのタイマーで見る）。返す関数で 1 つ減らし、0 になったら送らない
export const startOffscreen = (m: Matomezu, p: Processes = processes) => {
  const key = watchKey(m)
  const all = senders()
  const w = all.get(key) ?? { m, users: 0, at: 0 }
  all.set(key, w)
  w.users++
  const g = globalThis as { [offscreenTimer]?: ReturnType<typeof setInterval> }
  g[offscreenTimer] ??= setInterval(() => sendOffscreen(seen(), p), OFFSCREEN_CHECK)
  let released = false
  return () => {
    if (released) return
    released = true
    w.users--
    if (w.users > 0) return
    all.delete(key)
    if (all.size > 0) return
    clearInterval(g[offscreenTimer])
    delete g[offscreenTimer]
  }
}

// replacesOfNew は、会話 sessionID が、まだモデルを呼んでいない（最初のターンの）会話なら、それが置き換えた前の会話（replaced.ts。無ければ undefined）。
// 既にある会話へ切り替えただけなら、置き換えではない。見分けは、会話がモデルに送った入力の量（tokens.input が 0 か）による推し量りで、
// opencode に「新しく作った会話」の印が無いため。外れて 0 でない新しい会話は、移さないだけ（参加は前の会話に残る）
const replacesOfNew = async (session: SessionApi, r: Replaced, sessionID: string) => {
  if (!r.arrivals.has(sessionID) && r.left.size === 0) return undefined
  const info = await session.get({ sessionID }).catch(() => undefined)
  if (info === undefined || (info.tokens?.input ?? 0) > 0) {
    r.arrivals.delete(sessionID)
    return undefined
  }
  return replacesOf(r, sessionID)
}

// talked は、利用者の発言で始まったターン e（prompt のフック）を matomezu m に知らせ、答えを会話に当てる。
// 新しい会話の最初のターンなら、TUI がそれに置き換えた前の会話を添える（matomezu が参加者を移す）
export const talked = async (
  session: SessionApi,
  m: Matomezu,
  say: Say,
  e: PromptEvent,
  p: Processes = processes,
  r: Replaced = replaced(),
) => {
  if (await isChild(session, e.sessionID)) return
  const replaces = await replacesOfNew(session, r, e.sessionID)
  await answerTurn(
    session,
    m,
    say,
    { sessionID: e.sessionID, prompt: e.prompt?.text ?? "", woken: marked(e.metadata), replaces },
    p,
  )
}

// 知らせ済みの、起こす知らせの入力の id（ターンの中でモデルを呼ぶたびに context のフックが走るので、1 度だけ知らせる）
const wakes = shared<true>("wakes")

// wokenTurn は、起こす知らせ（matomezu opencode deliver が synthetic の入力で渡す。prompt のフックは走らない）で始まったターンを、
// そのターンの最初のモデルの呼び出し（context のフック e）で matomezu m に知らせ、答えを会話に当てる。
// 文脈の項目は次の段から効くので、AI に足す文（参加を伝える文も）を、この呼び出しにも足す物（addUpdates）として返す
export const wokenTurn = async (
  session: SessionApi,
  m: Matomezu,
  say: Say,
  e: ContextEvent,
  p: Processes = processes,
): Promise<string[]> => {
  const last = e.messages?.at(-1)
  if (last?.id === undefined || last.role !== "user" || !marked(last.metadata) || wakes().has(last.id)) return []
  wakes().set(last.id, true)
  if (await isChild(session, e.sessionID)) return []
  const prompt = (last.content ?? []).map(c => c.text ?? "").join("")
  const move = clearsOf(m)?.handoff(last.metadata, prompt)
  const { texts, held } = await answerTurn(
    session,
    m,
    say,
    { sessionID: e.sessionID, prompt, woken: true, replaces: move?.from },
    p,
  )
  move?.done(held)
  return texts
}

// 会話ごとの、会話のコンパクトが始まったときの会話の頭のメッセージの id（compaction のフックで付け、済んだのを見たら外す）と、最後に見た会話の頭のメッセージの id
const compacting = shared<string>("compacting")
const heads = shared<string>("heads")

// onCompaction は、会話 sessionID のコンパクトが始まった（compaction のフック。要約するモデルの呼び出しの前）印を付ける
export const onCompaction = (sessionID: string) => {
  compacting().set(sessionID, heads().get(sessionID) ?? "")
}

// compactedTurn は、モデルの呼び出し（context のフック e）が、会話のコンパクトが済んだあとの最初の物なら（会話の頭が、印を付けたときと違う新しい要約。keepID を持つ）、
// matomezu m に知らせ（matomezu opencode hook compacted）、渡し直す参加を伝える文を項目に入れ、この呼び出しにも足す物（addUpdates）として返す。
// opencode には会話の始まりのフックが無いので、Claude Code・Codex の SessionStart（source compact）の代わりにここで見分ける
export const compactedTurn = async (
  session: SessionApi,
  m: Matomezu,
  e: ContextEvent,
  p: Processes = processes,
): Promise<string[]> => {
  const head = e.messages?.[0]
  if (head?.id !== undefined) heads().set(e.sessionID, head.id)
  const before = compacting().get(e.sessionID)
  if (before === undefined || head?.id === undefined || head.id === before || head.metadata?.keepID === undefined)
    return []
  compacting().delete(e.sessionID)
  if (await isChild(session, e.sessionID)) return []
  const answer = await ask(m, ["opencode", "hook", "compacted"], { session_id: e.sessionID }, p)
  return applyEntries(session, e.sessionID, { joined: answer.joined, forAi: answer.forAi }, false)
}

// variant を選んでいないときに opencode が入れる名前（opencode v2.3.0 の context のフックで確かめた）
const NO_VARIANT = "default"

// sendModel は、会話 e のモデルか effort を、そのターンでまだ知らせていないか前に知らせた物と違えば、matomezu m に知らせる（--host は opencode hook prompt と同じ理由で渡さない）。
// 送っている間の呼び出しが重ねて送らないよう先に覚え、matomezu が知らせたと答えなければ忘れて、次のモデルの呼び出しで送り直す（答えを持たない古い matomezu には、呼び出しのたびに送る）
export const sendModel = async (session: SessionApi, m: Matomezu, e: ContextEvent, p: Processes = processes) => {
  const model = e.model?.id ? [e.model.providerID, e.model.id].filter(Boolean).join("/") : ""
  const variant = e.model?.variant ?? ""
  const level = variant === NO_VARIANT ? "" : variant
  const told = JSON.stringify([model, level])
  if (model === "" || (await isChild(session, e.sessionID)) || models().get(e.sessionID) === told) return
  models().set(e.sessionID, told)
  const input = JSON.stringify({ session_id: e.sessionID, model, effort: { level } })
  const ran = await p.run(m, ["opencode", "hook", "model"], input)
  const { sent } = readAnswer(ran.out) as { sent?: boolean }
  if (sent !== true && models().get(e.sessionID) === told) models().delete(e.sessionID)
}

// ツールを使い終えたフック（tool の execute.after）が受け取る物のうち、使う所
export type ToolAfterEvent = { sessionID: string; tool: string; status?: string; input?: unknown }

// editedPaths は、ファイルを編集するツール tool の入力 input が編集したファイル（edit・write は path（古い opencode は filePath）、apply_patch・patch は patchText の足す・直す・消す・移す行）
export const editedPaths = (tool: string, input: unknown): string[] => {
  if (typeof input !== "object" || input === null) return []
  const fields = input as { path?: unknown; filePath?: unknown; patchText?: unknown }
  const file = typeof fields.path === "string" ? fields.path : fields.filePath
  if ((tool === "edit" || tool === "write") && typeof file === "string") return [file]
  if ((tool !== "apply_patch" && tool !== "patch") || typeof fields.patchText !== "string") return []
  return [...fields.patchText.matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): ([^\r\n]+)/gm)]
    .map(h => h[1]?.trim() ?? "")
    .filter(path => path !== "")
}

// 会話ごとの、次のモデルの呼び出しで AI に渡す worktree 重複通知の文
const worktreeNotices = shared<string>("worktreeNotices")

// rootOf は、会話 sessionID の一番上の会話（サブエージェントの会話なら、親をたどった先。聞けなければ sessionID）
const rootOf = async (session: SessionApi, sessionID: string) => {
  const passed = new Set<string>()
  let at = sessionID
  while (!passed.has(at)) {
    passed.add(at)
    const info = await session.get({ sessionID: at }).catch(() => undefined)
    if (info === undefined) return sessionID
    if (!info.parentID) return at
    at = info.parentID
  }
  return sessionID
}

// 会話ごとの、最後に始めたツールの使い終わりの知らせ（waiting は、前の知らせが済むのを待っている。root は一番上の会話）
type ToolReport = { waiting: boolean; root: Promise<string>; sent: Promise<unknown> }
const toolReports = shared<ToolReport>("toolReports")

// toolUsed は、会話 sessionID がツールを使い終えた事を matomezu m に知らせる（matomezu opencode hook tool-used。サブエージェントの会話なら toolEdited と同じ形）。
// 1 度に 1 つだけ送り、送っている間に使い終えた物は、次の 1 つにまとめる（execute は、中のツールをいくつも続けて使う）
export const toolUsed = (session: SessionApi, m: Matomezu, sessionID: string, p: Processes = processes) => {
  const before = toolReports().get(sessionID)
  if (before?.waiting) return before.sent
  const report: ToolReport = {
    waiting: before !== undefined,
    root: before?.root ?? rootOf(session, sessionID),
    sent: Promise.resolve(),
  }
  toolReports().set(sessionID, report)
  report.sent = quietly(async () => {
    await before?.sent
    report.waiting = false
    const root = await report.root
    const subagent = root === sessionID ? {} : { agent_id: sessionID }
    await p.run(m, ["opencode", "hook", "tool-used"], JSON.stringify({ session_id: root, ...subagent }))
  }).finally(() => {
    if (toolReports().get(sessionID) === report) toolReports().delete(sessionID)
  })
  return report.sent
}

// 会話ごとの、送り終えていないターンの終わりの知らせ
const turnEnds = shared<Promise<unknown>>("turnEnds")

// turnEnded は、会話 sessionID（directory はそのフォルダ）のターンが終わった事を matomezu m に知らせる（matomezu opencode hook turn-ended。サブエージェントの会話は知らせない）。
// ツールの使い終わりがあとから届くと、常駐がターンの途中に戻すので、この会話とそのサブエージェントの、送っている途中の知らせを待つ（中断すると、サブエージェントの物も同時に来る）
const turnEnded = async (session: SessionApi, m: Matomezu, sessionID: string, directory: string, p: Processes) => {
  if (await isChild(session, sessionID)) return
  await Promise.all([...toolReports().values()].map(async r => (await r.root) === sessionID && r.sent))
  await p.run(m, ["opencode", "hook", "turn-ended"], JSON.stringify({ session_id: sessionID, cwd: directory }))
}

// toolEdited は、ファイルを編集したツール（e）のあとに、編集先の worktree を matomezu m に知らせ（matomezu opencode hook edit。サブエージェントの会話なら、参加者の結ばれた一番上の会話で、サブエージェントの id を添える）、
// 答えの文を、その会話の次のモデルの呼び出しで渡すよう覚える（opencode には、編集の前に AI へ文を渡す口が無い）。directory は会話を開いたフォルダ
export const toolEdited = async (
  session: SessionApi,
  m: Matomezu,
  e: ToolAfterEvent,
  directory: string,
  p: Processes = processes,
) => {
  const paths = editedPaths(e.tool, e.input)
  if (paths.length === 0 || (e.status !== undefined && e.status !== "completed")) return
  const root = await rootOf(session, e.sessionID)
  const subagent = root === e.sessionID ? {} : { agent_id: e.sessionID }
  const ran = await p.run(
    m,
    ["opencode", "hook", "edit"],
    JSON.stringify({ session_id: root, ...subagent, cwd: directory, paths }),
  )
  if (ran.failed !== undefined) return
  const notice = (readAnswer(ran.out) as { notice?: string }).notice
  if (!notice) return
  const kept = worktreeNotices().get(e.sessionID)
  worktreeNotices().set(e.sessionID, kept ? `${kept}\n${notice}` : notice)
}

// worktreeTurn は、会話の、覚えた worktree 重複通知の文を、このモデルの呼び出し（context のフック e）に足す物（addUpdates）として返し、忘れる
export const worktreeTurn = (e: ContextEvent): string[] => {
  const notice = worktreeNotices().get(e.sessionID)
  if (notice === undefined) return []
  worktreeNotices().delete(e.sessionID)
  return [notice]
}

// opencode v2.3.0 の session.usage.updated は会話の累計（題名の生成分も含む）。
// 本体の表示に合わせ、モデルを呼んだ 1 回の開始と終わりを組にして、最後の応答の量を知らせる。
const STEP_STARTED = "session.step.started"
const STEP_ENDED = "session.step.ended"
type StepModel = { id: string; providerID: string }
type Step = {
  type: string
  location?: { directory?: string }
  data: {
    sessionID: string
    assistantMessageID: string
    model?: StepModel
    tokens?: { input: number; output: number; reasoning: number; cache: { read: number; write: number } }
  }
}
export type UsageApi = {
  session: SessionApi
  location?: { directory?: string }
  event: { subscribe(input: { types: string[]; signal: AbortSignal }): Promise<AsyncIterable<Step>> }
  model: { list(): Promise<{ data: (StepModel & { limit?: { context?: number } })[] }> }
}

// watchUsage は、応答ごとの量と、ターンの終わりを matomezu m に知らせる。turns は、このフォルダでターンが始まった会話（始まりのフックが足し、終わったら外す。
// 最初の応答の前に失敗・中断したターンの終わりも知らせるため、応答とは別に持つ）
export const watchUsage = async (
  ctx: UsageApi,
  m: Matomezu,
  signal: AbortSignal,
  p: Processes = processes,
  offer?: Offer,
  turns = new Set<string>(),
) => {
  const active = new Map<string, Step["data"]>()
  // v2.3.0 の execution の終わりには location が無い。このフォルダで応答した会話だけを扱う。
  const answered = new Set<string>()
  // 知らせは会話ごとの列で順に送る。イベントは受けたらすぐ列に並べ、ほかの会話の遅い知らせに待たせない
  const queues = new Map<string, Promise<unknown>>()
  const enqueue = (sessionID: string, work: () => Promise<unknown>) => {
    const sent = (queues.get(sessionID) ?? Promise.resolve())
      .then(() => quietly(work))
      .finally(() => {
        if (queues.get(sessionID) === sent) queues.delete(sessionID)
      })
    queues.set(sessionID, sent)
    return sent
  }
  const events = await ctx.event.subscribe({ types: [STEP_STARTED, STEP_ENDED, ...EXECUTION_ENDED], signal })
  for await (const e of events) {
    if (signal.aborted) break
    const { sessionID, assistantMessageID, tokens } = e.data
    if (EXECUTION_ENDED.has(e.type)) {
      active.delete(sessionID)
      const directory = ctx.location?.directory ?? process.cwd()
      if (turns.delete(sessionID)) {
        const sent = enqueue(sessionID, () => turnEnded(ctx.session, m, sessionID, directory, p)).finally(() => {
          if (turnEnds().get(sessionID) === sent) turnEnds().delete(sessionID)
        })
        turnEnds().set(sessionID, sent)
      }
      void enqueue(sessionID, async () => {
        if (answered.delete(sessionID) && e.type === SUCCEEDED && offer) clearsOf(m)?.ready(sessionID, offer)
      })
      continue
    }
    if (ctx.location?.directory && e.location?.directory !== ctx.location.directory) continue
    if (e.type === STEP_STARTED) {
      active.set(sessionID, e.data)
      continue
    }
    const start = active.get(sessionID)
    if (!start || start.assistantMessageID !== assistantMessageID || e.type !== STEP_ENDED) continue
    active.delete(sessionID)
    void enqueue(sessionID, async () => {
      if (await isChild(ctx.session, sessionID)) return
      answered.add(sessionID)
      const used = tokens ? tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write : 0
      const models = await ctx.model.list().catch(() => undefined)
      const model = models?.data.find(x => x.providerID === start.model?.providerID && x.id === start.model.id)
      await p.run(
        m,
        ["opencode", "hook", "context-use"],
        JSON.stringify({ session_id: sessionID, used, limit: model?.limit?.context }),
      )
    })
  }
  await Promise.all(queues.values())
}
