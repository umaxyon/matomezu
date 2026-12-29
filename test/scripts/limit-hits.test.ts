import { expect, test } from "bun:test"
import {
  collect,
  journalArgs,
  type Known,
  type Line,
  MACHINE,
  messageOf,
  noticeText,
  type Open,
  parseLines,
  remember,
  type Session,
  sessionsIn,
  settle,
} from "../../scripts/limit-hits"
import type { Proc } from "../../scripts/mem-cap"

const ROOT = "/user.slice/user-1000.slice/user@1000.service"
const SLICE = `${ROOT}/matomezu.slice/matomezu-sessions.slice`
const START = { at: 0, seq: 0, log: "log" }
const none: Open = { hits: {} }

// カーネルのログの行の形（読む所だけ）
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
  [name]: { cgroup: `${SLICE}/${name}`, pids, cwd: `/w/${name}`, at: 0 },
})
const LATER = 100_000
const dead = () => false
const live = () => true
const done = (open: Open, known: Known, alive: (s: Session) => boolean) => settle(open, known, LATER, alive).done

test("止められた物が AI か、AI の流したコマンドかを pid で分け、続く Killed process で 2 度数えない", () => {
  const known = { ...session("a.scope", [10]), ...session("b.scope", [20]) }
  const open = collect(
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
  expect(done(open, known, live)).toEqual([
    { limit: SLICE, from: 1000, to: 3000, stopped: ["a.scope"], commands: { "b.scope": { claude: 1 } } },
  ])
})

test("コマンドだけが止まったときは知らせない", () => {
  const known = session("a.scope", [10])
  const open = collect(none, read(oom(SLICE, `${SLICE}/a.scope`, "bun", 11), killed("bun", 11)), known)
  expect(Object.keys(open.hits)).toEqual([SLICE])
  expect(settle(open, known, LATER, live)).toEqual({
    open: { hits: {}, last: { limit: SLICE, at: 1000 } },
    known,
    done: [],
  })
})

test("oom-kill: の行が間引かれても、AI が止まった事を落とさない", () => {
  const known = session("a.scope", [10])
  const lines = read(
    oom(SLICE, `${SLICE}/a.scope`, "bun", 11),
    killed("bun", 11),
    killed("git", 12),
    killed("claude", 10),
  )
  expect(done(collect(none, lines, known), known, live)).toMatchObject([{ stopped: ["a.scope"], more: true }])
})

test("AI の行がどれも無くても、止められた物のいた scope の AI が居なければ、止まったと見る", () => {
  const known = session("a.scope", [10])
  const lines = parseLines(
    row(1, "a.scope: A process of this unit has been killed by the OOM killer.", "a.scope"),
    START,
  )
  const open = collect(none, lines, known)
  expect(done(open, known, dead)).toMatchObject([{ limit: `${SLICE}/a.scope`, stopped: ["a.scope"] }])
  expect(done(open, known, live)).toEqual([])
  // 控えに無い scope（テストの枠など）は拾わない
  expect(collect(none, lines, {}).hits).toEqual({})
})

test("2 つのセッションがそれぞれ自分の上限に当たったとき、混ぜない", () => {
  const known = { ...session("a.scope", [10]), ...session("b.scope", [20]) }
  const a = `${SLICE}/a.scope`
  const unit = row(3, "b.scope: A process of this unit has been killed by the OOM killer.", "b.scope")
  const lines = parseLines([row(1, oom(a, a, "claude", 10)), row(2, killed("claude", 10)), unit].join("\n"), START)
  expect(done(collect(none, lines, known), known, live)).toMatchObject([
    { limit: a, stopped: ["a.scope"], commands: {} },
  ])
})

test("AI が止まったあとコマンドが止められ続けても、知らせるのは 1 度だけ", () => {
  const known = session("a.scope", [10])
  const lines = read(oom(SLICE, `${SLICE}/a.scope`, "bash", 11))
  const first = settle(collect(none, lines, known), known, LATER, dead)
  expect(first.done).toMatchObject([{ stopped: ["a.scope"] }])
  expect(settle(collect(first.open, lines, first.known), first.known, LATER, dead).done).toEqual([])
})

test("止められ始めるより前に普通に終えた AI は、止まったに入れない", () => {
  const known = session("a.scope", [10])
  const line = parseLines(row(600, oom(SLICE, `${SLICE}/a.scope`, "cat", 11)), START)
  expect(settle(collect(none, line, known), known, 700_000, dead).done).toEqual([])
})

test("途中で切れた行は飛ばす", () => {
  expect(parseLines(`${row(1, killed("a", 1))}\n{"__SEQNUM":"2","MES`, START)).toHaveLength(1)
})

test("テストの枠とほかの枠で止められた物は拾わない", () => {
  const tests = `${ROOT}/matomezu.slice/matomezu-tests.slice/run-r1.scope`
  const trial = `${ROOT}/m1trial.slice/run-r2.scope`
  const { hits } = collect(
    none,
    read(oom(tests, tests, "tail", 5), killed("tail", 5), killed("tail", 6), oom(trial, trial, "tail", 7)),
    session("a.scope", [10]),
  )
  expect(hits).toEqual({})
})

test("機械全体のメモリが尽きた行も読む", () => {
  const known = session("a.scope", [10])
  const line = `oom-kill:constraint=CONSTRAINT_NONE,nodemask=(null),cpuset=user.slice,mems_allowed=0,global_oom,task_memcg=${SLICE}/a.scope,task=claude,pid=10,uid=1000`
  expect(done(collect(none, read(line), known), known, live)).toMatchObject([{ limit: MACHINE, stopped: ["a.scope"] }])
})

test("開発の常駐が自分の上限で止まったときも拾う", () => {
  const cgroup = `${ROOT}/app.slice/run-r9.scope`
  const known: Known = { "run-r9.scope": { cgroup, pids: [30], at: 0 } }
  const [hit] = done(collect(none, read(oom(cgroup, cgroup, "matomezu", 30)), known), known, live)
  expect(hit?.stopped).toEqual(["run-r9.scope"])
  expect(hit && noticeText(hit, () => "常駐")).toContain("常駐の上限 3GB）\n- 止まった: 常駐")
})

test("続けて止められる間は区切らず、長く続けば区切る", () => {
  const known = session("a.scope", [10])
  const open = collect(none, read(oom(SLICE, `${SLICE}/a.scope`, "claude", 10)), known)
  expect(settle(open, known, 2000, live).done).toEqual([])
  expect(settle(open, known, 17_000, live).done).toHaveLength(1)
  const long: Open = { hits: { [SLICE]: { limit: SLICE, from: 0, to: 60_000, stopped: ["a.scope"], commands: {} } } }
  expect(settle(long, known, 61_000, live).done).toHaveLength(1)
})

test("読んだ行は捨てる。ログが替わったら時刻で比べる", () => {
  const out = [row(1, killed("a", 1)), row(2, killed("b", 2)), row(1, killed("c", 3), undefined, "new")].join("\n")
  expect(parseLines(out, { at: 1500, seq: 1, log: "log" }).map(l => l.seq)).toEqual([2])
  expect(parseLines(out, { at: 500, seq: 1, log: "log" }).map(l => l.seq)).toEqual([2, 1])
})

test("6 時間より前へはさかのぼらない", () => {
  const day = 24 * 60 * 60
  expect(journalArgs(START, 2 * day * 1000)).toContain(`--since=@${2 * day - 6 * 60 * 60 - 60}`)
})

test("知らせは main_manager へ、止まった AI とコマンドだけ止まったセッションを分けて書く。読み直しても同じ id", () => {
  const hit = {
    limit: SLICE,
    from: new Date(2026, 11, 29, 22, 46, 58).getTime(),
    to: new Date(2026, 11, 29, 22, 47, 20).getTime(),
    stopped: ["a", "b"],
    commands: { a: { bun: 1 }, c: { bun: 2, bash: 30 }, d: {} },
    more: true as const,
  }
  const message = messageOf(hit, scope => `${scope}_work`)
  expect(message).toMatchObject({ to: "main_manager", id: `${hit.from}-matomezu-sessions.slice` })
  expect(message.text).toBe(
    [
      "メモリの上限で止められた（12-29 22:46〜22:47、セッションの枠の全体 12GB）",
      "- 止まった: a_work、b_work",
      "- コマンドだけ止まった: c_work（bash 30、bun 2 以上）、d_work",
    ].join("\n"),
  )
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

test("opencode の裏のサーバーが止まったら、画面が生きていても AI が止まったと見る", () => {
  const procs = [proc(20, 1, ["opencode"]), proc(21, 20, ["opencode", "serve", "--service"]), proc(22, 21, ["bun"])]
  const known = remember({}, procs, [], 0, () => undefined)
  const lines = read(oom(`${SLICE}/a.scope`, `${SLICE}/a.scope`, "opencode", 21))
  expect(done(collect(none, lines, known), known, live)).toMatchObject([{ stopped: ["a.scope"], commands: {} }])
})

test("ほかの AI が中から起こした opencode のサーバーは、親を失っても、その AI に数えない", () => {
  const serve = ["opencode", "serve", "--service"]
  const procs = [proc(1, 0, ["claude"]), proc(2, 1, ["bash"]), proc(3, 2, serve), proc(4, 0, serve)]
  expect([...sessionsIn(procs).values()].map(ps => ps.map(p => p.pid))).toEqual([[1]])
})

test("画面を閉じて opencode のサーバーだけが残っても、控えの作業フォルダは画面の物のまま", () => {
  const server = proc(21, 20, ["opencode", "serve", "--service"])
  const opened = remember({}, [{ ...proc(20, 1, ["opencode"]), cwd: "/w/wt" }, server], [], 0, () => undefined)
  const left = remember(opened, [{ ...server, ppid: 1, cwd: "/home/u" }], [], 1000, () => undefined)
  expect(left["a.scope"]).toMatchObject({ cwd: "/w/wt", at: 1000 })
})

test("控えは止まったあとも 1 日残し、常駐には作業フォルダを付けない", () => {
  const cgroup = `${ROOT}/app.slice/r.scope`
  const resident = { ...proc(7, 0, ["matomezu", "serve"]), cgroup }
  const known = remember({}, [proc(1, 0, ["claude"])], [resident], 1000, () => "/t")
  expect(known["a.scope"]).toMatchObject({ pids: [1], cwd: "/w", transcript: "/t" })
  expect(known["r.scope"]).toEqual({ cgroup, pids: [7], at: 1000 })
  expect(remember(known, [], [], 60_000, () => undefined)["a.scope"]?.pids).toEqual([1])
  expect(remember(known, [], [], 1000 + 25 * 60 * 60_000, () => undefined)).toEqual({})
})
