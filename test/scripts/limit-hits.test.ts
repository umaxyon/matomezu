import { expect, test } from "bun:test"
import {
  AGAIN_MS,
  collect,
  countRefused,
  due,
  journalArgs,
  type Known,
  type Line,
  MACHINE,
  type Open,
  parseLines,
  remember,
  sessionsIn,
} from "../../scripts/limit-hits"
import type { Proc } from "../../scripts/mem-cap"

const ROOT = "/user.slice/user-1000.slice/user@1000.service"
const SLICE = `${ROOT}/matomezu.slice/matomezu-sessions.slice`
const START = { at: 0, seq: 0, log: "log" }
const none: Open = { hits: {} }

// 本物のログの行の形（2026-12-29 の件から、読む所だけ残した）
const oom = (limit: string, scope: string, name: string, pid: number) =>
  `oom-kill:constraint=CONSTRAINT_MEMCG,nodemask=(null),cpuset=user.slice,mems_allowed=0,oom_memcg=${limit},task_memcg=${scope},task=${name},pid=${pid},uid=1000`
const killed = (name: string, pid: number) =>
  `Memory cgroup out of memory: Killed process ${pid} (${name}) total-vm:1048600kB, anon-rss:1043712kB, UID:1000 oom_score_adj:0`
const row = (seq: number, message: string, unit?: string, log = "log") =>
  JSON.stringify({
    __REALTIME_TIMESTAMP: String(seq * 1_000_000),
    __SEQNUM: String(seq),
    __SEQNUM_ID: log,
    MESSAGE: message,
    ...(unit ? { USER_UNIT: unit } : {}),
  })
const read = (...messages: string[]): Line[] => parseLines(messages.map((m, i) => row(i + 1, m)).join("\n"), START)

const session = (name: string, pids: number[]): Known => ({
  [name]: { cgroup: `${SLICE}/${name}`, ai: "claude", pids, cwd: "/w", refused: 0, at: 0 },
})

test("止められた物が AI か、AI の流したコマンドかを pid で分け、続く Killed process で 2 度数えない", () => {
  const known = { ...session("a.scope", [10]), ...session("b.scope", [20]) }
  const { hits } = collect(
    none,
    read(
      oom(SLICE, `${SLICE}/a.scope`, "claude", 10),
      killed("claude", 10),
      // 名前が claude でも、控えた AI でなければコマンド
      oom(SLICE, `${SLICE}/b.scope`, "claude", 21),
      killed("claude", 21),
    ),
    known,
  )
  expect(Object.values(hits)).toEqual([
    {
      limit: SLICE,
      kind: "memory",
      from: 1000,
      to: 3000,
      stopped: ["a.scope"],
      commands: { "b.scope": { claude: 1 } },
      others: 0,
    },
  ])
})

test("oom-kill: の行が間引かれても、AI が止まった事と数を落とさない", () => {
  const { hits } = collect(
    none,
    read(oom(SLICE, `${SLICE}/a.scope`, "bun", 11), killed("bun", 11), killed("git", 12), killed("claude", 10)),
    session("a.scope", [10]),
  )
  expect(Object.values(hits)).toMatchObject([{ stopped: ["a.scope"], commands: { "a.scope": { bun: 1 } }, others: 1 }])
})

test("テストの枠とほかの枠で止められた物は拾わない", () => {
  const tests = `${ROOT}/matomezu.slice/matomezu-tests.slice/run-r1.scope`
  const trial = `${ROOT}/m1trial.slice/run-r2.scope`
  const { hits } = collect(
    none,
    read(oom(tests, tests, "tail", 5), killed("tail", 5), killed("tail", 6), oom(trial, trial, "tail", 7)),
    {},
  )
  expect(hits).toEqual({})
})

test("機械全体のメモリが尽きた行も読む", () => {
  const { hits } = collect(
    none,
    read(
      `oom-kill:constraint=CONSTRAINT_NONE,nodemask=(null),cpuset=user.slice,mems_allowed=0,global_oom,task_memcg=${SLICE}/a.scope,task=claude,pid=10,uid=1000`,
    ),
    session("a.scope", [10]),
  )
  expect(Object.values(hits)).toMatchObject([{ limit: MACHINE, stopped: ["a.scope"] }])
})

test("systemd の行だけが残った scope も、数の分からないコマンドとして載せる", () => {
  const lines = parseLines(
    row(1, "a.scope: A process of this unit has been killed by the OOM killer.", "a.scope"),
    START,
  )
  expect(Object.values(collect(none, lines, session("a.scope", [10])).hits)).toMatchObject([
    { limit: `${SLICE}/a.scope`, commands: { "a.scope": {} } },
  ])
  // 控えに無い scope（テストの枠など）は拾わない
  expect(collect(none, lines, {}).hits).toEqual({})
})

test("読んだ行は捨てる。ログが替わったら時刻で比べる", () => {
  const out = [row(1, killed("a", 1)), row(2, killed("b", 2)), row(1, killed("c", 3), undefined, "new")].join("\n")
  expect(parseLines(out, { at: 1500, seq: 1, log: "log" }).map(l => l.seq)).toEqual([2])
  expect(parseLines(out, { at: 500, seq: 1, log: "log" }).map(l => l.seq)).toEqual([2, 1])
})

test("カーソルは渡さず、1 日より前へはさかのぼらない", () => {
  const day = 24 * 60 * 60
  expect(journalArgs(START, 2 * day * 1000)).toContain(`--since=@${day - 60}`)
})

test("新しいプロセスを作れなかった事は、ログの行と増えた回数を 1 つにまとめる", () => {
  const known = session("a.scope", [10])
  const seen = collect(none, read(`cgroup: fork rejected by pids controller in ${SLICE}/a.scope`), known)
  const once = countRefused(seen, known, 2000, () => 7)
  expect(Object.values(once.open.hits)).toMatchObject([{ kind: "tasks", refused: 7, stopped: [] }])
  // 2 度目はログに出ないので、増えた分で分かる
  const again = countRefused(none, once.known, 3000, () => 9)
  expect(Object.values(again.open.hits)).toMatchObject([{ kind: "tasks", refused: 2 }])
  expect(countRefused(none, again.known, 4000, () => 9).open.hits).toEqual({})
})

test("初めの分はすぐ、続きは間を空けて 1 通に。AI が止まった事はためない", () => {
  const open = collect(none, read(oom(SLICE, `${SLICE}/a.scope`, "bun", 11)), {})
  const [key = ""] = Object.keys(open.hits)
  expect(due(open, {}, 2000)).toEqual([])
  expect(due(open, {}, 20_000)).toEqual([key])
  expect(due(open, { [key]: 1000 }, 20_000)).toEqual([])
  expect(due(open, { [key]: 1000 }, 1000 + AGAIN_MS)).toEqual([key])
  const stopped = collect(open, read(killed("claude", 10)), session("a.scope", [10]))
  expect(due(stopped, { [key]: 1000 }, 20_000)).toEqual([key])
})

const proc = (pid: number, ppid: number, argv: string[], scope = "a.scope"): Proc => ({
  pid,
  ppid,
  argv,
  cwd: "/w",
  cgroup: `${SLICE}/${scope}`,
})

test("AI は、頭と、matomezu run の子。AI が中から流した AI は入れない", () => {
  const procs = [
    proc(1, 0, ["claude"]),
    proc(2, 1, ["bash"]),
    proc(3, 2, ["claude", "-p"]),
    proc(4, 0, ["matomezu", "run", "codex"], "b.scope"),
    proc(5, 4, ["codex"], "b.scope"),
    proc(6, 5, ["codex", "exec"], "b.scope"),
  ]
  expect([...sessionsIn(procs)].map(([cgroup, ps]) => [cgroup, ps.map(p => p.pid)])).toEqual([
    [`${SLICE}/a.scope`, [1]],
    [`${SLICE}/b.scope`, [4, 5]],
  ])
})

test("止まった AI の控えは、1 日残す", () => {
  const look = { transcript: () => "/t.jsonl", refused: () => 0 }
  const known = remember({}, [proc(1, 0, ["claude"])], 1000, look)
  expect(known["a.scope"]).toMatchObject({ ai: "claude", pids: [1], transcript: "/t.jsonl" })
  expect(remember(known, [], 60_000, look)["a.scope"]?.pids).toEqual([1])
  expect(remember(known, [], 1000 + 25 * 60 * 60_000, look)).toEqual({})
})
