// AI のセッションがメモリやタスク数の上限（scripts/mem-cap.ts）に当たった事を見つけ、出来事ごとにまとめる。見張り（scripts/merge-results.ts）だけが使う。
// 止められたあとは scope もプロセスも消えるので、動いている間に scope ごとの AI のプロセスと作業フォルダを控え（Known）、カーネルのログの pid と突き合わせる。
// カーネルは多いときに行を間引くので、1 種類の行だけに頼らない:
//   oom-kill:        どの上限に当たり、どの scope の何が止められたか
//   Killed process   止められた物の pid と名前（oom-kill: より多く残る）
//   OOM killer       止められた物のいた scope（systemd が書く。数は分からない）
//   fork rejected    タスク数の上限で、新しいプロセスを作れなかった。止められた物は無い。同じ cgroup の 2 度目からは出ないので、pids.events の増えた分も見る
// 見張りとテスターの AI もセッションの枠の中にいる。一緒に止められたら、テスターが戻って見張りを流し直してから、止まっていた間の分を読んで届ける
import { ALL, baseName, isSession, type Proc, SLICES } from "./mem-cap"

// systemd が scope の OOM を書く行の印（SD_MESSAGE_UNIT_OUT_OF_MEMORY）
const UNIT_OOM = "fe6faa94e7774663a0da52717891d8ef"
const PATTERN = "oom-kill:|Killed process|fork rejected|OOM killer"
// 読んだ所より少し前から読み、読んだ行は通し番号で捨てる（WSL の時計は数秒戻る）
const OVERLAP_SEC = 60
const LOOKBACK_MS = 24 * 60 * 60_000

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
  | { kind: "refused"; scope: string }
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
  const refused = /fork rejected by pids controller in (\S+)/.exec(message)
  if (refused) return { kind: "refused", scope: refused[1] ?? "" }
  if (unit && message.includes("killed by the OOM killer")) return { kind: "unit", scope: unit }
  return undefined
}

// journalctl の json の行のうち、mark のあとの、上限に当たった物
export function parseLines(out: string, mark: Mark): Line[] {
  return out.split("\n").flatMap(text => {
    if (!text) return []
    const r = JSON.parse(text) as Record<string, unknown>
    const at = Number(r.__REALTIME_TIMESTAMP) / 1000
    const seq = Number(r.__SEQNUM)
    const log = String(r.__SEQNUM_ID)
    if (log === mark.log ? seq <= mark.seq : at <= mark.at) return []
    const seen = seenOf(String(r.MESSAGE), typeof r.USER_UNIT === "string" ? r.USER_UNIT : undefined)
    return seen ? [{ at, seq, log, seen }] : []
  })
}

// ---- 動いているセッションの控え ----

// scope 1 つの控え。cgroup は道の全部、pids は AI のプロセス、refused は pids.events の max
export type Session = {
  cgroup: string
  ai: string
  pids: number[]
  cwd: string
  transcript?: string
  refused: number
  at: number
}
// scope の名前ごと
export type Known = Record<string, Session>

const KEEP_MS = 24 * 60 * 60_000

// cgroup の道のうち、セッションの枠のすぐ下の scope までの道（セッションの枠の外なら undefined）
export function sessionScope(cgroup: string): string | undefined {
  const parts = cgroup.split("/")
  const at = parts.indexOf(SLICES.sessions.slice) + 1
  return at > 0 && parts[at]?.endsWith(".scope") ? parts.slice(0, at + 1).join("/") : undefined
}

// scope ごとの、セッションの頭と、頭が matomezu run ならその子の AI。AI が中から流した別の AI（claude -p など）は入れない
export function sessionsIn(procs: Proc[]): Map<string, Proc[]> {
  const byPid = new Map(procs.map(p => [p.pid, p]))
  const above = (p: Proc) => {
    const seen = new Set<number>([p.pid])
    for (let up = byPid.get(p.ppid); up && !seen.has(up.pid); up = byPid.get(up.ppid)) {
      if (isSession(up)) return up
      seen.add(up.pid)
    }
    return undefined
  }
  const isRun = (p: Proc) => baseName(p.argv[0] ?? "") === "matomezu"
  const found = new Map<string, Proc[]>()
  for (const p of procs) {
    const scope = sessionScope(p.cgroup)
    if (!scope || !isSession(p)) continue
    const up = above(p)
    if (up && !(isRun(up) && !above(up))) continue
    found.set(scope, [...(found.get(scope) ?? []), p])
  }
  return found
}

// 控えを今の様子で更新する。消えた scope の控えは、あとから届くログのために KEEP_MS 残す
export function remember(
  known: Known,
  procs: Proc[],
  now: number,
  look: { transcript: (p: Proc) => string | undefined; refused: (cgroup: string) => number },
): Known {
  const next: Known = Object.fromEntries(Object.entries(known).filter(([, s]) => now - s.at < KEEP_MS))
  for (const [cgroup, ps] of sessionsIn(procs)) {
    const ai = ps.find(p => baseName(p.argv[0] ?? "") !== "matomezu") ?? ps[0]
    if (!ai) continue
    const name = baseName(cgroup)
    const transcript = look.transcript(ai)
    next[name] = {
      cgroup,
      ai: baseName(ai.argv[0] ?? ""),
      // 前に控えた AI が止まったあとに更新しても、その pid を失わない
      pids: [...new Set([...(known[name]?.pids ?? []), ...ps.map(p => p.pid)])],
      cwd: ai.cwd,
      ...(transcript ? { transcript } : {}),
      refused: known[name]?.refused ?? look.refused(cgroup),
      at: now,
    }
  }
  return next
}

// ---- 出来事にまとめる ----

// 1 つの上限に当たった、まだ知らせていない分。stopped は止められた AI の scope、commands は scope ごとの止められたコマンドの名前と数
export type Hit = {
  limit: string
  kind: "memory" | "tasks"
  from: number
  to: number
  stopped: string[]
  commands: Record<string, Record<string, number>>
  // どの scope か分からない数
  others: number
  // 作れなかった回数（分かるときだけ）
  refused?: number
}
// open は上限ごと。last は最後に見たメモリの上限（間引かれて上限の分からない行を、これに足す）
export type Open = { hits: Record<string, Hit>; last?: string }

const isMemory = (limit: string) =>
  limit === MACHINE ||
  baseName(limit) === ALL.slice ||
  baseName(limit) === SLICES.sessions.slice ||
  !!sessionScope(limit)

export function collect(open: Open, lines: Line[], known: Known): Open {
  const hits: Record<string, Hit> = structuredClone(open.hits)
  let last = open.last
  const hitOf = (limit: string, kind: Hit["kind"], at: number): Hit => {
    const key = `${kind}:${limit}`
    hits[key] ??= { limit, kind, from: at, to: at, stopped: [], commands: {}, others: 0 }
    const hit = hits[key]
    hit.to = Math.max(hit.to, at)
    return hit
  }
  const byPid = new Map(Object.entries(known).flatMap(([name, s]) => s.pids.map(pid => [pid, name] as const)))
  // oom-kill: の行で数えた pid（続く Killed process の行で 2 度数えない）
  const counted = new Set<number>()
  const count = (hit: Hit, pid: number, name: string, scope: string | undefined) => {
    const ai = byPid.get(pid)
    if (ai) {
      if (!hit.stopped.includes(ai)) hit.stopped.push(ai)
      return
    }
    if (!scope) {
      hit.others++
      return
    }
    hit.commands[scope] ??= {}
    const names = hit.commands[scope]
    names[name] = (names[name] ?? 0) + 1
  }
  for (const { at, seen } of lines) {
    if (seen.kind === "limit") {
      last = seen.limit
      const scope = sessionScope(seen.scope)
      counted.add(seen.pid)
      if (scope) count(hitOf(seen.limit, "memory", at), seen.pid, seen.name, baseName(scope))
    } else if (seen.kind === "killed") {
      if (counted.delete(seen.pid)) continue
      const ai = byPid.get(seen.pid)
      if (last && isMemory(last)) count(hitOf(last, "memory", at), seen.pid, seen.name, undefined)
      else if (ai) count(hitOf(known[ai]?.cgroup ?? ai, "memory", at), seen.pid, seen.name, undefined)
    } else if (seen.kind === "unit") {
      const session = known[seen.scope]
      if (session) hitOf(last && isMemory(last) ? last : session.cgroup, "memory", at).commands[seen.scope] ??= {}
    } else {
      const scope = sessionScope(seen.scope)
      if (scope) hitOf(scope, "tasks", at)
    }
  }
  return { hits, ...(last ? { last } : {}) }
}

// 控えの後に pids.events の max が増えた scope を、作れなかった回数として足す
export function countRefused(
  open: Open,
  known: Known,
  now: number,
  refusedOf: (cgroup: string) => number | undefined,
): { open: Open; known: Known } {
  const hits = structuredClone(open.hits)
  const next = { ...known }
  for (const [name, s] of Object.entries(known)) {
    const max = refusedOf(s.cgroup)
    if (max === undefined || max <= s.refused) continue
    const key = `tasks:${s.cgroup}`
    hits[key] ??= { limit: s.cgroup, kind: "tasks", from: now, to: now, stopped: [], commands: {}, others: 0 }
    hits[key].to = Math.max(hits[key].to, now)
    hits[key].refused = (hits[key].refused ?? 0) + max - s.refused
    next[name] = { ...s, refused: max }
  }
  return { open: { ...open, hits }, known: next }
}

// 続けて止められる間は区切らない。それでも SETTLE_MAX_MS で区切る
const SETTLE_MS = 15_000
const SETTLE_MAX_MS = 60_000
// 同じ上限の 2 通目からは、この間ためて 1 通にする。AI が止まった事はためない
export const AGAIN_MS = 10 * 60_000

// 知らせる時が来た物（上限ごとの印）。sent は、上限ごとの最後に知らせた時刻
export function due(open: Open, sent: Record<string, number>, now: number): string[] {
  return Object.entries(open.hits)
    .filter(([key, hit]) => {
      if (now - hit.to < SETTLE_MS && now - hit.from < SETTLE_MAX_MS) return false
      return hit.stopped.length > 0 || now - (sent[key] ?? Number.NEGATIVE_INFINITY) >= AGAIN_MS
    })
    .map(([key]) => key)
}
