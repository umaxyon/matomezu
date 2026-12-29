// AI のセッションか開発の常駐が、メモリの上限（scripts/mem-cap.ts）で止められた事を見つけ、main_manager への知らせにする。見張り（scripts/merge-results.ts）だけが使う。
// 知らせるのは AI か常駐が止まったときだけ。中のコマンドだけが止まったときと、タスク数の上限（新しいプロセスを作れないだけで、何も止められない）は知らせない。
// 止められたあとは scope もプロセスも消えるので、動いている間に scope ごとのプロセスと作業フォルダを控え（Known）、カーネルのログの pid と突き合わせる。
// カーネルは多いときに行を間引くので、1 種類の行だけに頼らない:
//   oom-kill:        どの上限に当たり、どの scope の何が止められたか
//   Killed process   止められた物の pid と名前（oom-kill: より多く残る）
//   OOM killer       止められた物のいた scope（systemd が書く）。AI の pid の行が無くても、その scope の AI が居なくなっていれば止まったと見る
// 見張りとテスターの AI もセッションの枠の中にいる。一緒に止められたら、テスターが戻って見張りを流し直してから、止まっていた間の分を読んで届ける
import { spawn, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  ALL,
  baseName,
  capUsable,
  devResidents,
  isSession,
  type Proc,
  RESIDENT_LIMIT,
  readProcs,
  SLICES,
} from "./mem-cap"
import { queueDir } from "./merge-queue"
import { procFile } from "./proc"
import { MANAGER, type Message, writeAtomic, writeResult } from "./request-store"
import { transcriptOf, workroomOf } from "./sessions"

// systemd が scope の OOM を書く行の印（SD_MESSAGE_UNIT_OUT_OF_MEMORY）
const UNIT_OOM = "fe6faa94e7774663a0da52717891d8ef"
const PATTERN = "oom-kill:|Killed process|OOM killer"
// 読んだ所より少し前から読み、読んだ行は通し番号で捨てる（WSL の時計は数秒戻る）
const OVERLAP_SEC = 60
const LOOKBACK_MS = 6 * 60 * 60_000
// 見張りの印（scripts/merge-results.ts の WATCH_STALE_MS）が古くならない間に諦める
const READ_LIMIT_MS = 90_000
// 間引かれて上限の分からない行を、前に見た上限に足してよい間
const SAME_LIMIT_MS = 60_000

// 続きを読む所。seq は journal の通し番号で、log（通し番号の組）が替わったら時刻で比べる
export type Mark = { at: number; seq: number; log: string }

// journalctl に渡す引数。無くなったカーソルを渡すと黙って全部の行が返るので、カーソルは使わない
export const journalArgs = (mark: Mark, now: number): string[] => [
  "_TRANSPORT=kernel",
  "+",
  `MESSAGE_ID=${UNIT_OOM}`,
  `--since=@${Math.floor(Math.max(mark.at, now - LOOKBACK_MS) / 1000) - OVERLAP_SEC}`,
  `--grep=${PATTERN}`,
  "--output=json",
  "--no-pager",
]

export type Seen =
  | { kind: "limit"; limit: string; scope: string; pid: number; name: string }
  | { kind: "killed"; pid: number; name: string }
  | { kind: "unit"; scope: string }
export type Line = { at: number; seq: number; log: string; seen: Seen }

// 機械全体のメモリが尽きたとき（上限の cgroup が無い）
export const MACHINE = "machine"

function seenOf(message: string, unit: string | undefined): Seen | undefined {
  const limit =
    /oom-kill:constraint=.*?(?:oom_memcg=([^,]*)|global_oom),(?:.*,)?task_memcg=([^,]*),task=(.*),pid=(\d+)/.exec(
      message,
    )
  if (limit)
    return {
      kind: "limit",
      limit: limit[1] ?? MACHINE,
      scope: limit[2] ?? "",
      name: limit[3] ?? "",
      pid: Number(limit[4]),
    }
  const killed = /Killed process (\d+) \((.*?)\)(?: |,|$)/.exec(message)
  if (killed) return { kind: "killed", pid: Number(killed[1]), name: killed[2] ?? "" }
  if (unit && message.includes("killed by the OOM killer")) return { kind: "unit", scope: unit }
  return undefined
}

// journalctl も枠の中で動くので、途中で止められて切れた行が来うる
function rowOf(text: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    return undefined
  }
}

// journalctl の json の行のうち、mark のあとの、上限に当たった物
export function parseLines(out: string, mark: Mark): Line[] {
  return out.split("\n").flatMap(text => {
    const r = rowOf(text)
    if (!r) return []
    const at = Number(r.__REALTIME_TIMESTAMP) / 1000
    const seq = Number(r.__SEQNUM)
    const log = String(r.__SEQNUM_ID)
    if (log === mark.log ? seq <= mark.seq : at <= mark.at) return []
    const seen = seenOf(String(r.MESSAGE), typeof r.USER_UNIT === "string" ? r.USER_UNIT : undefined)
    return seen ? [{ at, seq, log, seen }] : []
  })
}

// ---- 動いているセッションと常駐の控え ----

// scope 1 つの控え。cgroup は道の全部、pids は AI（常駐なら常駐）のプロセスで、続けて数えられるように前の分も残す。cwd の無い物は常駐
export type Session = { cgroup: string; pids: number[]; cwd?: string; transcript?: string; at: number }
// scope の名前ごと
export type Known = Record<string, Session>

const KEEP_MS = 24 * 60 * 60_000

// cgroup の道のうち、セッションの枠のすぐ下の scope までの道（セッションの枠の外なら undefined）
export function sessionScope(cgroup: string): string | undefined {
  const parts = cgroup.split("/")
  const at = parts.indexOf(SLICES.sessions.slice) + 1
  return at > 0 && parts[at]?.endsWith(".scope") ? parts.slice(0, at + 1).join("/") : undefined
}

const isRun = (p: Proc) => baseName(p.argv[0] ?? "") === "matomezu"

// opencode の、画面の会話を動かす裏のサーバー
const isOpencode = (p: Proc) => baseName(p.argv[0] ?? "") === "opencode"
const isServer = (p: Proc) => isOpencode(p) && p.argv[1] === "serve"

// scope ごとの、セッションの頭と、頭が matomezu run ならその子の AI、頭が opencode の画面ならその子のサーバー。
// AI が中から流した別の AI（claude -p など）は入れない
export function sessionsIn(procs: Proc[]): Map<string, Proc[]> {
  const byPid = new Map(procs.map(p => [p.pid, p]))
  const above = (p: Proc) => {
    const passed = new Set<number>([p.pid])
    for (let up = byPid.get(p.ppid); up && !passed.has(up.pid); up = byPid.get(up.ppid)) {
      if (isSession(up)) return up
      passed.add(up.pid)
    }
    return undefined
  }
  const found = new Map<string, Proc[]>()
  for (const p of procs) {
    const scope = sessionScope(p.cgroup)
    if (!scope || !isSession(p)) continue
    const up = above(p)
    if (up && !((isRun(up) || (isServer(p) && isOpencode(up))) && !above(up))) continue
    found.set(scope, [...(found.get(scope) ?? []), p])
  }
  // ほかの AI が中から起こした opencode は、画面が閉じるとサーバーだけが親を失って残る。その AI の控えに入れない
  for (const [scope, ps] of found)
    if (ps.some(p => !isRun(p) && !isOpencode(p)))
      found.set(
        scope,
        ps.filter(p => !isServer(p)),
      )
  return found
}

// 控えを今の様子で更新する。消えた scope の控えは、あとから届くログのために KEEP_MS 残す
export function remember(
  known: Known,
  procs: Proc[],
  residents: Proc[],
  now: number,
  transcript: (p: Proc) => string | undefined,
): Known {
  const next: Known = Object.fromEntries(Object.entries(known).filter(([, s]) => now - s.at < KEEP_MS))
  const pidsOf = (name: string, ps: Proc[]) => [...new Set([...(known[name]?.pids ?? []), ...ps.map(p => p.pid)])]
  for (const [cgroup, ps] of sessionsIn(procs)) {
    const ai = ps.find(p => !isRun(p) && !isServer(p)) ?? ps[0]
    if (!ai) continue
    const name = baseName(cgroup)
    const file = transcript(ai)
    // 画面を閉じて残ったサーバーは、作業フォルダがホームなので、控えた画面の作業フォルダを使う
    const cwd = (isServer(ai) ? known[name]?.cwd : undefined) ?? ai.cwd
    next[name] = { cgroup, pids: pidsOf(name, ps), cwd, ...(file ? { transcript: file } : {}), at: now }
  }
  for (const p of residents) {
    // セッションの scope にいる常駐は、外へ移される（scripts/mem-cap.ts の --adopt）まで、その scope の AI の控えを残す
    if (sessionScope(p.cgroup)) continue
    const name = baseName(p.cgroup)
    next[name] = { cgroup: p.cgroup, pids: pidsOf(name, [p]), at: now }
  }
  return next
}

// ---- 出来事にまとめる ----

// 1 つの上限で止められた分。stopped は止まった AI と常駐の scope、commands は scope ごとの止められたコマンドの名前と数。
// more は、ほかにも止められたが、行が間引かれてどの scope の物か分からないとき
export type Hit = {
  limit: string
  from: number
  to: number
  stopped: string[]
  commands: Record<string, Record<string, number>>
  more?: true
}
// hits は上限ごと。last は最後に見た上限（oom-kill: の行が間引かれて上限の分からない行を、これに足す）
export type Open = { hits: Record<string, Hit>; last?: { limit: string; at: number } }

export function collect(open: Open, lines: Line[], known: Known): Open {
  const hits = structuredClone(open.hits)
  let last = open.last
  const lastAt = (at: number) => (last && at - last.at < SAME_LIMIT_MS ? last.limit : undefined)
  const byPid = new Map(Object.entries(known).flatMap(([name, s]) => s.pids.map(pid => [pid, name] as const)))
  // 上限 limit が、cgroup にいる物に掛かるか
  const covers = (limit: string, cgroup: string) => limit === MACHINE || `${cgroup}/`.startsWith(`${limit}/`)
  const hitOf = (limit: string, at: number): Hit => {
    hits[limit] ??= { limit, from: at, to: at, stopped: [], commands: {} }
    const hit = hits[limit]
    hit.to = Math.max(hit.to, at)
    return hit
  }
  const stop = (hit: Hit, name: string) => {
    if (!hit.stopped.includes(name)) hit.stopped.push(name)
  }
  // oom-kill: の行で読んだ pid（すぐ後に同じ物の Killed process の行が続く）
  const counted = new Set<number>()
  for (const { at, seen } of lines) {
    if (seen.kind === "limit") {
      counted.add(seen.pid)
      last = { limit: seen.limit, at }
      const name = byPid.get(seen.pid)
      const scope = sessionScope(seen.scope)
      if (name) stop(hitOf(seen.limit, at), name)
      else if (scope) {
        const hit = hitOf(seen.limit, at)
        const names = hit.commands[baseName(scope)] ?? {}
        hit.commands[baseName(scope)] = names
        names[seen.name] = (names[seen.name] ?? 0) + 1
      }
      continue
    }
    if (seen.kind === "killed" && counted.delete(seen.pid)) continue
    const recent = lastAt(at)
    const name = seen.kind === "killed" ? byPid.get(seen.pid) : seen.scope
    const session = name ? known[name] : undefined
    if (!name || !session) {
      const hit = recent && seen.kind === "killed" ? hits[recent] : undefined
      if (hit) {
        hit.more = true
        hit.to = Math.max(hit.to, at)
      }
      continue
    }
    const hit = hitOf(recent && covers(recent, session.cgroup) ? recent : session.cgroup, at)
    if (seen.kind === "killed") stop(hit, name)
    else hit.commands[name] ??= {}
  }
  return { hits, ...(last ? { last } : {}) }
}

// 続けて止められる間は区切らない。それでも SETTLE_MAX_MS で区切る
const SETTLE_MS = 15_000
const SETTLE_MAX_MS = 60_000

// 止められた物のいた scope の AI が居ないとき、止められたと見るのは、止められ始める前のこの間に動いているのを見た AI だけ（前に普通に終えた物を入れない）
const SEEN_BEFORE_MS = 2 * 60_000

// 区切れた分を取り出す。止められた物のいた scope の AI が居なくなっていれば、止まったに足す。AI も常駐も止まっていない分は捨てる。
// 知らせた scope は控えの pids を空にし、そこでコマンドが止められ続けても 2 度知らせない（AI を起動し直すと、控えの更新で戻る）
export function settle(
  open: Open,
  known: Known,
  now: number,
  alive: (s: Session) => boolean,
): { open: Open; known: Known; done: Hit[] } {
  const hits: Record<string, Hit> = {}
  const done: Hit[] = []
  const next = { ...known }
  for (const [key, hit] of Object.entries(open.hits)) {
    if (now - hit.to < SETTLE_MS && now - hit.from < SETTLE_MAX_MS) {
      hits[key] = hit
      continue
    }
    const gone = Object.keys(hit.commands).filter(name => {
      const s = next[name]
      return s !== undefined && s.pids.length > 0 && s.at >= hit.from - SEEN_BEFORE_MS && !alive(s)
    })
    const stopped = [...new Set([...hit.stopped, ...gone])].filter(name => next[name]?.pids.length)
    for (const name of stopped) {
      const s = next[name]
      if (s) next[name] = { ...s, pids: [] }
    }
    if (stopped.length > 0) done.push({ ...hit, stopped })
  }
  return { open: { ...open, hits }, known: next, done }
}

// ---- 知らせの文 ----

function limitName(limit: string): string {
  if (limit === MACHINE) return "機械の全体"
  if (baseName(limit) === ALL.slice) return `matomezu の枠の全体 ${ALL.gb}GB`
  if (baseName(limit) === SLICES.sessions.slice) return `セッションの枠の全体 ${SLICES.sessions.gb}GB`
  if (sessionScope(limit)) return `セッション 1 つの上限 ${SLICES.sessions.scope.gb}GB`
  return `常駐の上限 ${RESIDENT_LIMIT.gb}GB`
}

const two = (n: number) => String(n).padStart(2, "0")
const clock = (d: Date) => `${two(d.getHours())}:${two(d.getMinutes())}`
// 1 つの scope で名前を出すコマンドの数
const COMMANDS_SHOWN = 3

function commandsOf(names: Record<string, number>, more: boolean): string {
  const all = Object.entries(names).sort((a, b) => b[1] - a[1])
  const shown = all.slice(0, COMMANDS_SHOWN).map(([name, n]) => `${name} ${n}`)
  const rest = all.length > COMMANDS_SHOWN ? " など" : more ? " 以上" : ""
  return shown.length === 0 ? "" : `（${shown.join("、")}${rest}）`
}

export function noticeText(hit: Hit, nameOf: (scope: string) => string): string {
  const from = new Date(hit.from)
  const to = new Date(hit.to)
  const day = `${two(from.getMonth() + 1)}-${two(from.getDate())}`
  const span = clock(from) === clock(to) ? clock(from) : `${clock(from)}〜${clock(to)}`
  const commands = Object.entries(hit.commands).filter(([scope]) => !hit.stopped.includes(scope))
  return [
    `メモリの上限で止められた（${day} ${span}、${limitName(hit.limit)}）`,
    `- 止まった: ${hit.stopped.map(nameOf).join("、")}`,
    ...(commands.length > 0
      ? [
          `- コマンドだけ止まった: ${commands.map(([scope, names]) => nameOf(scope) + commandsOf(names, hit.more === true)).join("、")}`,
        ]
      : []),
  ].join("\n")
}

export const messageOf = (hit: Hit, nameOf: (scope: string) => string): Message => ({
  // 書いた直後に落ちて読み直しても、同じファイルになる
  id: `${Math.floor(hit.from)}-${baseName(hit.limit)}`,
  at: new Date(hit.to).toISOString(),
  to: MANAGER,
  text: noticeText(hit, nameOf),
})

// 控えた scope の名前。AI はワークルームの名前（会話の記録から分からなければ worktree のフォルダの名前）
function nameIn(known: Known): (scope: string) => string {
  return scope => {
    const s = known[scope]
    if (!s) return scope
    if (s.cwd === undefined) return "開発の常駐（5300）"
    const jsonl = s.transcript && existsSync(s.transcript) ? readFileSync(s.transcript, "utf8") : ""
    return workroomOf(jsonl) ?? baseName(s.cwd)
  }
}

// ---- 見張り ----

type State = { mark: Mark; known: Known; open: Open }

const stateFile = (common: string) => join(queueDir(common), "limit-hits.json")

function readState(common: string): State | undefined {
  try {
    const s = JSON.parse(readFileSync(stateFile(common), "utf8")) as Partial<State>
    return s.mark && s.known && s.open?.hits ? { mark: s.mark, known: s.known, open: s.open } : undefined
  } catch {
    return undefined
  }
}

// 今のログの終わり
function tailMark(now: number): Mark {
  const r = spawnSync("journalctl", ["--lines=1", "--output=json", "--output-fields=MESSAGE", "--no-pager"], {
    encoding: "utf8",
  })
  try {
    const row = JSON.parse(r.stdout) as Record<string, string>
    return { at: now, seq: Number(row.__SEQNUM), log: String(row.__SEQNUM_ID) }
  } catch {
    return { at: now, seq: 0, log: "" }
  }
}

// ログの続き。読めなかったら undefined（当たる行が無いときも終わりのコードは 1 なので、標準エラーで見分ける）
function journal(mark: Mark, now: number): Promise<string | undefined> {
  return new Promise(done => {
    const child = spawn("journalctl", journalArgs(mark, now), {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: READ_LIMIT_MS,
    })
    let out = ""
    let err = ""
    child.stdout.setEncoding("utf8").on("data", s => {
      out += s
    })
    child.stderr.setEncoding("utf8").on("data", s => {
      err += s
    })
    child.on("error", () => done(undefined))
    child.on("close", (_, signal) => done(signal || err.trim() ? undefined : out))
  })
}

// 控えた AI（常駐）が、まだその scope にいるか
const aliveIn = (s: Session) => s.pids.some(pid => procFile(pid, "cgroup")?.includes(s.cgroup) === true)

const transcriptIn = (p: Proc) => (baseName(p.argv[0] ?? "") === "claude" ? transcriptOf(p.pid, p.cwd) : undefined)

const SCAN_EVERY_MS = 30_000

// 呼ぶたびにログの続きを読み、止まった AI と常駐の知らせを results に置く。控えは SCAN_EVERY_MS ごとに更新する。使えない所では何もしない
export function limitWatch(common: string): () => Promise<void> {
  if (!capUsable()) return async () => {}
  let scanned = 0
  let state = readState(common) ?? { mark: tailMark(Date.now()), known: {}, open: { hits: {} } }
  return async () => {
    const now = Date.now()
    const out = await journal(state.mark, now)
    const lines = parseLines(out ?? "", state.mark)
    const end = lines.at(-1)
    // 読めなかった回は進めず、次に同じ所から読む
    const at = out === undefined ? state.mark.at : Math.max(state.mark.at, now)
    const mark = { ...state.mark, at, ...(end ? { seq: end.seq, log: end.log } : {}) }
    // 控えを更新する前に、前の控えで読む
    const { open, known: told, done } = settle(collect(state.open, lines, state.known), state.known, now, aliveIn)
    for (const hit of done) writeResult(common, messageOf(hit, nameIn(state.known)))
    let known = told
    if (now - scanned >= SCAN_EVERY_MS) {
      const procs = readProcs()
      known = remember(known, procs, devResidents(procs), now, transcriptIn)
      scanned = now
    }
    // 知らせを置いてから、読んだ所を進める
    state = { mark, known, open }
    writeAtomic(stateFile(common), state)
  }
}
