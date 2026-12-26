// マシンの再起動後: bun scripts/restart-subs.ts --after-reboot [--dry-run] [sub2 sub6 ...]
// 名前を省くと qa を含む端末のサブ全員。稼働中は飛ばし、Claude Code は再参加、Codex は会話を再開する。
// Orca の端末で動くサブの Claude Code を、まとめて出直させる。既定は clear で出直す型（プロセスはそのまま、会話を空にする）。
// プロセスの中身を替えるとき（--relaunch・--env・--no-relay・モデルの指定）だけ、起動し直す型にする
//   bun scripts/restart-subs.ts [--dry-run] [--timeout-min <分>] [--relaunch] [--env <KEY=VAL>]... [--no-relay] <サブ>...
//   --relaunch: 起動し直す型にする
//   --env: 起動する claude に渡す環境変数（Code Mode などを試すとき）。渡したサブだけに効き、次に --env なしで起動し直せば外れる
//   --no-relay: claude-relay.sh を通さず claude を直に起動する。次に付けずに起動し直せば中継に戻る
//   <サブ> は sub4（sub4_work の略）・sub4_work・main_manager などのワークルーム名、モデルを指定するなら sub6:claude-fable-5-2（無ければ最後の会話のモデル）
// サブごとに並行して、次の順に進める。どこかで止まったサブは、そこで止めて理由を出す
//   1. 出直しの準備（ノートを直し、未コミットを残さない）を頼み、返事のターンが終わるのを会話の記録で待つ
//      （端末の tui-idle では待たない。会話がバックグラウンドの shell を持つと、手が空いても tui-idle にならない）
//   2. 最後の返事が READY_MARK で終わり、追跡するファイルに変更が無ければ、main を進めるロック（mainLock）を取る。
//      ロックは /reload-plugins と /mcp reconnect を送り終えるまで持つ（テスターが main を進めたあとに常駐とプラグインのキャッシュを作り直している間に出直さない）。
//   clear で出直す型
//   3a. /clear・/reload-plugins・/mcp reconnect を送り、ノートから続けるよう頼む（continuePrompt）。参加者は前の会話から新しい会話に移る（join し直さない）
//       /clear のあとも、前の会話のバックグラウンドの作業（shell・Monitor）は動き続ける。止めたときは、残りを手で送るコマンドを出す
//   4a. そのターンのフックが、前の会話から同じワークルームの参加者を移したと伝えたか（CARRIED）を BOUND_WAIT_MS まで待つ。伝えなければ止める
//       （新しく join した知らせでは通さない。移せなかったときに join し直させない）
//   起動し直す型
//   3b. /exit を送り、claude が終わるのを待つ。scripts/claude-relay.sh --model <モデル> を送り（--env があれば KEY=VAL を前に付け、--no-relay なら claude を直に）、
//      起動した claude の引数と環境変数がそのとおりかを確かめ（違えば止める）、/reload-plugins と /mcp reconnect を送り、join してノートから続けるよう頼む。
//      join の合言葉（link）はここで作り、開発の常駐に前もって承認させておく（画面で受け入れずに入る。開発用の口 /api/dev/rejoin-pass）
//   4b. join が参加者 id を返したら、手が空くのを待ち、ターンの始まりのフックが参加を伝えたか（セッションと参加者を結んだか）を BOUND_WAIT_MS まで待つ。
//      合言葉の受け入れの起こす知らせで、watch がターンを始めるはず。伝えなければ、もう一言（CONFIRM_PROMPT）送る。結ぶのはそのフックなので、
//      どのターンも始まらないと、画面で準備中のまま残る
// 終わりに、サブごとの結果を「結果: 」の 1 行にまとめて出す。全部が参加すれば 0 で終わる
// サブは Orca にエージェントとして見えない（claude-relay.sh で起動するため）ので、Orca の端末に打ち込んで進める。
// 端末は、そのワークルームに参加している claude のプロセスから探す（workroomOf・terminalOf）
import { execFile, execFileSync, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { promisify } from "node:util"
import { commonDir, mainLock, withMainLock } from "./git-main"
import { cwdOf, envOf, procFile, procPids, splitCmdline, statOf } from "./proc"
import { desktopRooms, discoverSubs, type RebootSub, resumeCommand, terminalRoom, waitForCodex } from "./reboot-subs"
import {
  carriedWorkroomSince,
  joinedSince,
  lastAssistantText,
  lastModel,
  latestTranscript,
  toldJoinedSince,
  transcriptOf,
  turnEndedSince,
  workroomOf,
} from "./sessions"

export const READY_MARK = "再起動の準備OK"
export const NG_MARK = "再起動の準備NG"
export const MCP_SERVER = "plugin:matomezu:matomezu"

export const CONFIRM_PROMPT = "参加の確かめです。返事は短く"
// join の返事のあと、フックが参加を伝えるのを待つ長さ（伝えなければ CONFIRM_PROMPT を送る）
const BOUND_WAIT_MS = 120_000

export type Target = { workroom: string; model?: string }

export function parseTarget(arg: string): Target {
  const [name, model] = arg.split(":", 2) as [string, string | undefined]
  // subN だけは subN_work の略として読む（main_manager などはそのまま）
  const workroom = /^sub\d+$/.test(name) ? `${name}_work` : name
  return model ? { workroom, model } : { workroom }
}

export type Readiness = "ready" | "not-ready" | "no-answer"

export function readiness(text: string | undefined): Readiness {
  if (text === undefined) return "no-answer"
  const tail = text.trim().split("\n").at(-1) ?? ""
  if (tail.includes(NG_MARK)) return "not-ready"
  return tail.includes(READY_MARK) ? "ready" : "not-ready"
}

export function preparePrompt(workroom: string, relaunch: boolean): string {
  return [
    relaunch
      ? `再起動の準備をしてください（main_manager がまとめて再起動します。あなたは ${workroom} のまま同じ worktree で起動し直されます）。`
      : `出直しの準備をしてください（main_manager が会話を空にして出直させます。あなたは ${workroom} のまま同じ worktree で続けます）。`,
    "- ワークルームノートと運用ノートを、今の状態と次にやる事に直す（チケットの事はチケットとワーカーブックへ）",
    "- 未コミットの変更を残さない。区切りでなく残すしかないときは、コミットせずに理由を書いて終える",
    `- 終わったら、最後の行に「${READY_MARK}」とだけ書く。準備できないときは最後の行に「${NG_MARK}: <理由>」と書く`,
  ].join("\n")
}

// clear で出直したあとに頼む文。参加は続いているので join させない
export function continuePrompt(): string {
  return "参加の文のノートから続けて（matomezu の参加は続いているので join しない）"
}

// clear で出直す型で、準備のあとに順に送る物（最後が続けるよう頼む文）
export function clearSteps(): string[] {
  return ["/clear", "/reload-plugins", `/mcp reconnect ${MCP_SERVER}`, continuePrompt()]
}

// 止めたときに出す、残りの steps を端末 handle へ手で送るコマンドの行
export function manualSteps(handle: string, steps: readonly string[], orca: string): string {
  const quote = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
  return [
    "手で続けるなら、テスターが main を進めていない間に、次を 1 行ずつ、前の物が済んでから送る:",
    ...steps.map(s => `  ${orca} terminal send --terminal ${handle} --text ${quote(s)} --enter`),
  ].join("\n")
}

export function rejoinPrompt(workroom: string, link: string): string {
  return `join してノートから続けて（ワークルーム ${workroom}、link は ${link} をそのまま使う）`
}

// claude-relay.sh に渡し、起動した claude がそのまま受けるはずの引数
export function launchArgs(model: string): string[] {
  return ["--model", model]
}

// --env で渡せる環境変数。端末に打ち込むので、引用の要らない文字だけにする
const ENV_PAIR = /^([A-Z_][A-Z0-9_]*)=([A-Za-z0-9_.:/@%+,-]*)$/

export function parseEnv(pair: string): [string, string] {
  const m = pair.match(ENV_PAIR)
  if (!m) throw new Error(`--env は KEY=VAL（KEY は大文字と _、VAL は引用の要らない文字）: ${pair}`)
  return [m[1] as string, m[2] as string]
}

// 端末に打ち込む起動の文
export function launchCommand(args: string[], env: [string, string][], relay = true): string {
  return [...env.map(([k, v]) => `${k}=${v}`), relay ? "scripts/claude-relay.sh" : "claude", ...args].join(" ")
}

// 起動した claude の /proc/<pid>/environ が、中継を通したか（claude-relay.sh は ANTHROPIC_BASE_URL を中継に向ける）
export function launchedThroughRelay(environ: string): boolean {
  return environ.split("\0").some(e => e.startsWith("ANTHROPIC_BASE_URL="))
}

// 起動した claude の /proc/<pid>/environ に、env がどれもそのとおりにあるか
export function launchedEnv(environ: string, env: [string, string][]): boolean {
  const got = new Set(environ.split("\0"))
  return env.every(([k, v]) => got.has(`${k}=${v}`))
}

// 起動した claude の cmdline が、プログラムの名前のあとに引数 args だけを受けたか
export function launchedWith(cmdline: string, args: string[]): boolean {
  const got = splitCmdline(cmdline).slice(1)
  return got.length === args.length && got.every((a, i) => a === args[i])
}

// 開発の常駐の保管庫フォルダ（MATOMEZU_HOME か、作業フォルダ cwd のリポジトリの git の共通のフォルダの隣の .dev-home）
function devHome(cwd: string): string {
  if (process.env.MATOMEZU_HOME) return process.env.MATOMEZU_HOME
  const common = execFileSync("git", ["rev-parse", "--git-common-dir"], { cwd, encoding: "utf8" }).trim()
  return join(dirname(resolve(cwd, common)), ".dev-home")
}

// 開発の常駐に、ワークルーム workroom の続きを合言葉 link で頼んだ join を前もって承認させる
async function passRejoin(cwd: string, workroom: string, link: string): Promise<void> {
  const server = JSON.parse(readFileSync(join(devHome(cwd), "server.json"), "utf8")) as { url: string; token: string }
  const res = await fetch(`${server.url}/api/dev/rejoin-pass`, {
    method: "POST",
    headers: { Authorization: `Bearer ${server.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ workroom, link }),
  })
  if (!res.ok) throw new Error(`再参加の承認が断られた: ${res.status} ${await res.text()}`)
}

const ORCA = process.env.ORCA_CLI_COMMAND || "orca-ide"

async function orca(args: string[], timeoutMs = 60_000): Promise<unknown> {
  const { stdout: out } = await promisify(execFile)(ORCA, [...args, "--json"], {
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  })
  const parsed = JSON.parse(out) as { ok?: boolean; result?: unknown; error?: unknown }
  if (parsed.ok === false) throw new Error(`orca ${args.join(" ")}: ${JSON.stringify(parsed.error)}`)
  return parsed.result
}

type Sub = { pid: number; handle: string; cwd: string }

// claude のプロセスの環境変数から、それが動いている Orca の端末（Orca が端末ごとに渡す ORCA_TERMINAL_HANDLE）
function terminalOf(pid: number): string | undefined {
  return envOf(pid, "ORCA_TERMINAL_HANDLE") || undefined
}

function allClaudePids(): number[] {
  return procPids().filter(pid => statOf(pid)?.comm === "claude")
}

// ワークルーム workroom に参加している、Orca の端末で動く claude
function findSub(workroom: string): Sub {
  const found = allClaudePids().flatMap(pid => {
    const handle = terminalOf(pid)
    const cwd = cwdOf(pid)
    if (!handle || cwd === undefined) return []
    const transcript = transcriptOf(pid, cwd)
    return transcript && workroomOf(readFileSync(transcript, "utf8")) === workroom ? [{ pid, handle, cwd }] : []
  })
  const [only, ...rest] = found
  if (!only || rest.length > 0) throw new Error(`${workroom} に参加している Orca の端末の claude が ${found.length} 個`)
  return only
}

function claudePids(cwd: string): number[] {
  return allClaudePids().filter(pid => cwdOf(pid) === cwd)
}

// main を進めるロック（tester.ts と同じ）を取る。返す関数で外す
async function holdMainLock(cwd: string): Promise<() => void> {
  const child = spawn("flock", [mainLock(commonDir(cwd)), "sh", "-c", "echo locked; cat >/dev/null"], {
    stdio: ["pipe", "pipe", "inherit"],
  })
  await new Promise<void>((res, rej) => {
    child.stdout.once("data", () => res())
    child.once("exit", code => rej(new Error(`main を進めるロックを取れなかった（${code}）`)))
  })
  return () => child.stdin.end()
}

function trackedChanges(cwd: string): string {
  return execFileSync("git", ["-C", cwd, "status", "--porcelain", "--untracked-files=no"], { encoding: "utf8" }).trim()
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function until(what: string, timeoutMs: number, ok: () => boolean): Promise<void> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (ok()) return
    await sleep(1000)
  }
  throw new Error(`${what} を待ち切れなかった`)
}

async function send(handle: string, text: string): Promise<void> {
  await orca(["terminal", "send", "--terminal", handle, "--text", text, "--enter"])
}

// 端末の最近の出力（止めたときに、何が打ち込まれたかを残す）
async function terminalTail(handle: string): Promise<string> {
  try {
    const out = (await orca(["terminal", "read", "--terminal", handle, "--limit", "40"])) as {
      terminal?: { tail?: string[] }
    }
    return out.terminal?.tail?.join("\n") ?? ""
  } catch (e) {
    return `（端末を読めない: ${(e as Error).message}）`
  }
}

async function waitIdle(handle: string, timeoutMs: number): Promise<void> {
  await orca(
    ["terminal", "wait", "--terminal", handle, "--for", "tui-idle", "--timeout-ms", String(timeoutMs)],
    timeoutMs + 30_000,
  )
}

// テスターが main を進めたあとに作り直したプラグインのキャッシュと MCP の常駐を、今の claude に読み直させる
async function reloadPlugins(handle: string, log: (s: string) => void): Promise<void> {
  for (const cmd of ["/reload-plugins", `/mcp reconnect ${MCP_SERVER}`]) {
    await send(handle, cmd)
    await sleep(3000)
    await waitIdle(handle, 120_000)
    log(`${cmd} を送った`)
  }
}

// 引数から読んだ物。relaunchFlag は --relaunch を付けたか
type Args = { dryRun: boolean; timeoutMs: number; env: [string, string][]; relay: boolean; relaunchFlag: boolean }
// サブごとの進め方。relaunch は決まった型（起動し直すか）
type Options = Omit<Args, "relaunchFlag"> & { relaunch: boolean }

// 起動し直す型にするか: --relaunch か、プロセスの中身を替える物（--env・--no-relay・モデルの指定）があるとき。ほかは clear で出直す
export function needsRelaunch(target: Target, a: Pick<Args, "env" | "relay" | "relaunchFlag">): boolean {
  return a.relaunchFlag || a.env.length > 0 || !a.relay || target.model !== undefined
}

async function refresh(target: Target, opts: Options): Promise<void> {
  const log = (s: string) => console.log(`[${target.workroom}] ${s}`)
  const sub = findSub(target.workroom)
  const term = { handle: sub.handle }
  const cwd = sub.cwd
  const transcript = transcriptOf(sub.pid, cwd)
  const model = target.model ?? (transcript ? lastModel(readFileSync(transcript, "utf8")) : undefined)
  // モデルを使うのは起動し直す型だけ
  if (!model && opts.relaunch) throw new Error("モデルが分からない（sub:モデル で指定する）")
  const pids = claudePids(cwd)
  log(
    `端末 ${term.handle}、${cwd}、モデル ${model ?? "不明"}、claude ${pids.join(",") || "なし"}、${opts.relaunch ? "起動し直す" : "clear で出直す"}`,
  )
  if (pids.length !== 1) throw new Error(`この worktree の claude が ${pids.length} 個`)
  if (opts.dryRun) return

  const askedAt = Date.now()
  await send(term.handle, preparePrompt(target.workroom, opts.relaunch))
  log(opts.relaunch ? "再起動の準備を頼んだ" : "出直しの準備を頼んだ")
  // 手が空いたかでは判じない（作業の途中で空いたと返ることがある）。返事の最後の行に印が出るまで待つ
  const answer = () => {
    const now = latestTranscript(cwd)
    const text = now ? lastAssistantText(readFileSync(now, "utf8"), askedAt) : undefined
    return text
      ?.trim()
      .split("\n")
      .at(-1)
      ?.match(new RegExp(`${READY_MARK}|${NG_MARK}`))
      ? text
      : undefined
  }
  await until("準備の返事", opts.timeoutMs, () => answer() !== undefined)
  const state = readiness(answer())
  if (state !== "ready") throw new Error(`準備ができていない（${state}）。端末を見る`)
  // 返事のターンが終わるのは、端末（tui-idle）でなく会話の記録で見る。会話がバックグラウンドの shell を持つと、手が空いても tui-idle にならない
  const ended = () => {
    const now = latestTranscript(cwd)
    return now !== undefined && turnEndedSince(readFileSync(now, "utf8"), askedAt)
  }
  await until("準備の返事のターンの終わり", 120_000, ended).catch(e => {
    throw opts.relaunch ? e : withManualSteps(e, term.handle, clearSteps())
  })
  const changes = trackedChanges(cwd)
  if (changes) throw new Error(`未コミットの変更が残っている:\n${changes}`)

  if (opts.relaunch && model) return relaunchAndRejoin(term.handle, cwd, model, target.workroom, opts, log)
  return clearAndContinue(term.handle, cwd, target.workroom, log)
}

// 起動し直す型: /exit して claude を起動し直し、合言葉で join し直させる（プロセスの中身を替えるとき）
async function relaunchAndRejoin(
  handle: string,
  cwd: string,
  model: string,
  workroom: string,
  opts: Options,
  log: (s: string) => void,
): Promise<void> {
  log("main を進めるロックを待つ")
  const release = await holdMainLock(cwd)
  try {
    await send(handle, "/exit")
    await until("claude の終わり", 60_000, () => claudePids(cwd).length === 0)
    log("終えた")

    // 終えた claude への端末の答えが、打ち込む文の途中に混ざらないよう、届き終わるまで待つ。
    // Ctrl+U は、文より前に残った文字だけを消す。文の後ろに混ざった物は、起動の引数を確かめて止める
    await sleep(3000)
    await orca(["terminal", "send", "--terminal", handle, "--text", "\x15"])
    const args = launchArgs(model)
    await send(handle, launchCommand(args, opts.env, opts.relay))
    await until("claude の起動", 120_000, () => claudePids(cwd).length === 1)
    const [launched] = claudePids(cwd)
    if (launched === undefined) throw new Error("起動した claude が見つからない")
    const cmdline = procFile(launched, "cmdline") ?? ""
    if (!launchedWith(cmdline, args)) {
      throw new Error(
        `起動した claude の引数が違う: ${JSON.stringify(splitCmdline(cmdline))}。端末を見る\n${await terminalTail(handle)}`,
      )
    }
    const environ = procFile(launched, "environ") ?? ""
    if (!launchedEnv(environ, opts.env))
      throw new Error(`起動した claude に環境変数が渡っていない: ${launchCommand([], opts.env)}`)
    if (!opts.relay && launchedThroughRelay(environ))
      throw new Error("--no-relay なのに起動した claude に ANTHROPIC_BASE_URL がある")
    log(opts.env.length > 0 ? "claude の起動の引数と環境変数を確かめた" : "claude の起動の引数を確かめた")
    await sleep(5000)
    await waitIdle(handle, 120_000)
    await reloadPlugins(handle, log)
  } finally {
    release()
  }
  await rejoin(handle, cwd, workroom, log, opts.timeoutMs)
}

async function rejoin(handle: string, cwd: string, workroom: string, log: (s: string) => void, idleTimeout?: number) {
  const link = randomUUID()
  await passRejoin(cwd, workroom, link)
  const joinAskedAt = Date.now()
  await send(handle, rejoinPrompt(workroom, link))
  log("join してノートから続けるよう頼んだ（前もって承認した合言葉で）")
  await until("join の参加者 id", 600_000, () => {
    const now = latestTranscript(cwd)
    return now ? joinedSince(readFileSync(now, "utf8"), joinAskedAt) : false
  })
  if (idleTimeout !== undefined) await waitIdle(handle, idleTimeout)
  const bound = () => {
    const now = latestTranscript(cwd)
    return now ? toldJoinedSince(readFileSync(now, "utf8"), joinAskedAt) : false
  }
  try {
    await until("フックが参加を伝える", BOUND_WAIT_MS, bound)
    log("参加した（受け入れの知らせで始まったターンのフックが、セッションと結んだ）")
  } catch {
    await send(handle, CONFIRM_PROMPT)
    if (idleTimeout === undefined) await until("フックが参加を伝える", BOUND_WAIT_MS, bound)
    log("参加した。フックが参加を伝えなかったので、セッションと結ぶため、もう一言送った")
  }
}

// clear で出直す型: /clear で会話を空にし、ノートから続けるよう頼む。サーバーが /clear で置き換えた会話の参加者を新しい会話に移すので、join し直さない。
// 移ったことは、頼んだターンのフックが伝える「参加しました」のワークルーム名で確かめる
async function clearAndContinue(
  handle: string,
  cwd: string,
  workroom: string,
  log: (s: string) => void,
): Promise<void> {
  const steps = clearSteps()
  let sent = 0
  const askedAt = await (async () => {
    log("main を進めるロックを待つ")
    const release = await holdMainLock(cwd)
    try {
      for (const cmd of steps.slice(0, -1)) {
        await send(handle, cmd)
        sent++
        await sleep(3000)
        await waitIdle(handle, 120_000)
        log(`${cmd} を送った`)
      }
    } finally {
      release()
    }
    const at = Date.now()
    await send(handle, steps.at(-1) ?? "")
    sent++
    log("ノートから続けるよう頼んだ")
    return at
  })().catch(e => {
    throw withManualSteps(e, handle, steps.slice(sent))
  })
  const told = () => {
    const now = latestTranscript(cwd)
    return now ? carriedWorkroomSince(readFileSync(now, "utf8"), askedAt) : undefined
  }
  await until("フックが前の会話から参加者を移したと伝える", BOUND_WAIT_MS, () => told() !== undefined)
  if (told() !== workroom) throw new Error(`clear のあと、${workroom} でなく ${told()} に参加している。端末を見る`)
  log("参加したまま出直した（clear の前の参加者が新しい会話に移った）")
}

// 止めた理由 e に、残りの steps を手で送るコマンドを足す（残りが無ければ e のまま）
function withManualSteps(e: unknown, handle: string, steps: readonly string[]): unknown {
  if (steps.length === 0) return e
  const why = e instanceof Error ? e.message : String(e)
  return new Error(`${why}\n${manualSteps(handle, steps, ORCA)}`)
}

// サブごとの結果の 1 行。done は済んだサブに付ける言葉。止めたサブは理由のはじめの行だけ（全部は止めたときに出している）
export function resultLine(workrooms: string[], results: PromiseSettledResult<unknown>[], done: string): string {
  const each = workrooms.map((w, i) => {
    const r = results[i]
    if (r?.status !== "rejected") return `${w} ${done}`
    const why = r.reason instanceof Error ? r.reason.message : String(r.reason)
    return `${w} 止めた: ${why.split("\n")[0]}`
  })
  return `結果: ${each.join(" / ")}`
}

function running(cwd: string): boolean {
  return procPids().some(pid => {
    const comm = statOf(pid)?.comm
    return (comm === "claude" || comm === "codex") && cwdOf(pid) === cwd
  })
}

async function revive(sub: RebootSub, dryRun: boolean): Promise<string> {
  const { cwd, room } = sub
  if (running(cwd)) return "稼働中のため飛ばしました"
  let command: string
  if (sub.program === "codex") command = resumeCommand(sub.id)
  else {
    if (!sub.model || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(sub.model)) throw new Error("最後のモデルを確認できません")
    command = launchCommand(launchArgs(sub.model), [])
  }
  if (dryRun) return `${cwd} で ${command}`
  const created = (await orca([
    "terminal",
    "create",
    "--worktree",
    `path:${cwd}`,
    "--title",
    room,
    "--command",
    command,
  ])) as { terminal: { handle: string } }
  const handle = created.terminal.handle
  if (!handle) throw new Error("新しい端末が見つかりません")
  const log = (s: string) => console.log(`[${room}] ${s}`)
  if (sub.program === "codex") {
    await waitForCodex(
      async () => {
        const { terminal } = (await orca(["terminal", "read", "--terminal", handle, "--screen"])) as {
          terminal: { status: string; tail: string[] }
        }
        if (terminal.status === "exited") throw new Error("Codex の端末が終了しました")
        return terminal.tail.join("\n")
      },
      async () => {
        await orca(["terminal", "send", "--terminal", handle, "--text", "r"])
      },
      sleep,
    )
    return "Codex の会話を再開しました"
  }
  await until("claude の起動", 120_000, () => claudePids(cwd).some(pid => terminalOf(pid) === handle))
  await sleep(6000)
  await waitIdle(handle, 120_000)
  await reloadPlugins(handle, log)
  await rejoin(handle, cwd, room, log)
  return "Claude Code が参加しました"
}

export async function rebootResults(subs: RebootSub[], rooms: string[], run: (sub: RebootSub) => Promise<string>) {
  const names = [...new Set(rooms.length ? rooms : subs.map(s => s.room))].sort()

  return Promise.all(
    names.map(async room => {
      try {
        const [sub, ...others] = subs.filter(s => s.room === room)
        if (!sub) throw new Error("会話の記録が見つかりません")
        if (others.length) throw new Error("作業フォルダの候補が複数あります")
        return { ok: true, line: `[${room}] ${await run(sub)}` }
      } catch (e) {
        return {
          ok: false,
          line: `[${room}] 失敗: ${(e instanceof Error ? e.message : String(e)).replace(/\s+/g, " ")}`,
        }
      }
    }),
  )
}

async function afterReboot(args: string[], dryRun: boolean): Promise<number> {
  const names = args.filter(a => a !== "--after-reboot" && a !== "--dry-run")
  const rooms = names.map(a => parseTarget(a).workroom)
  if (names.some(a => a.includes(":")) || !rooms.every(terminalRoom)) {
    console.error("使い方: bun scripts/restart-subs.ts --after-reboot [--dry-run] [sub2 sub6 qa1_haiku ...]")
    return 2
  }
  const { subs, errors } = await discoverSubs()
  const run = () => rebootResults(subs, rooms, sub => revive(sub, dryRun))
  const results = dryRun ? await run() : await withMainLock(commonDir(process.cwd()), run)
  if (!results.length) errors.push("端末のサブが会話の記録から見つかりません")
  for (const error of errors) console.error(error)
  for (const r of results) console.log(r.line)
  console.log(`デスクトップは手で開いてください: ${desktopRooms.join("・")}`)
  if (!dryRun) console.log("復元を確認してから、切れた古い端末のタブを手で閉じてください。")
  return !errors.length && results.every(r => r.ok) ? 0 : 1
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const dryRun = args.includes("--dry-run")
  if (args.includes("--after-reboot")) process.exit(await afterReboot(args, dryRun))
  const ti = args.indexOf("--timeout-min")
  const timeoutMs = (ti >= 0 ? Number(args[ti + 1]) : 30) * 60_000
  const env = args.flatMap((a, i) => (args[i - 1] === "--env" ? [parseEnv(a)] : []))
  const targets = args
    .filter((a, i) => !a.startsWith("--") && !(ti >= 0 && i === ti + 1) && args[i - 1] !== "--env")
    .map(parseTarget)
  if (targets.length === 0) {
    console.error(
      "使い方: bun scripts/restart-subs.ts [--dry-run] [--timeout-min <分>] [--relaunch] [--env <KEY=VAL>]... [--no-relay] <サブ>...",
    )
    process.exit(2)
  }
  const read: Args = {
    dryRun,
    timeoutMs,
    env,
    relay: !args.includes("--no-relay"),
    relaunchFlag: args.includes("--relaunch"),
  }
  const { relaunchFlag: _, ...each } = read
  const results = await Promise.allSettled(targets.map(t => refresh(t, { ...each, relaunch: needsRelaunch(t, read) })))
  let failed = 0
  results.forEach((r, i) => {
    if (r.status === "rejected") {
      failed++
      console.error(`[${targets[i]?.workroom}] 止めた: ${(r.reason as Error).message}`)
    }
  })
  console.log(
    resultLine(
      targets.map(t => t.workroom),
      results,
      dryRun ? "確かめた" : "参加した",
    ),
  )
  process.exit(failed ? 1 : 0)
}
