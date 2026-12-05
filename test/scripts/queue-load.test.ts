import { expect, test } from "bun:test"
import {
  busiest,
  cpuShares,
  loadNote,
  medians,
  memShares,
  parseCpuLine,
  parseMemAvailable,
  parseStat,
  placeOf,
  type Ran,
  ranOf,
  type Sample,
  slowdown,
} from "../../scripts/queue-load"

const trees = ["/w/main", "/w/main-queue", "/t/feat-work6"]

test("cwd は、いちばん長く合う worktree の名前になり、どれにも無ければ other", () => {
  expect(placeOf("/w/main/web", trees)).toBe("main")
  expect(placeOf("/w/main-queue", trees)).toBe("main-queue")
  expect(placeOf("/t/feat-work6/e2e", trees)).toBe("feat-work6")
  expect(placeOf("/home/x", trees)).toBe("other")
  expect(placeOf("", trees)).toBe("other")
})

test("/proc/<pid>/stat から、名前に空白や括弧があっても utime+stime を読む", () => {
  const stat = "123 (my (odd) name) S 1 2 3 4 5 6 7 8 9 10 250 50 0 0 20 0"
  expect(parseStat(stat)).toEqual({ comm: "my (odd) name", ticks: 300 })
  expect(parseStat("garbage")).toBeUndefined()
})

test("/proc/stat の cpu の行から、全体と steal の刻みを読む", () => {
  expect(parseCpuLine("cpu  10 0 5 80 1 0 2 3 0 0\ncpu0 1 2 3")).toEqual({ total: 101, steal: 3 })
  expect(parseCpuLine("intr 1")).toBeUndefined()
})

test("前の回との刻みの差で CPU を測り、worktree ごとに足して多い順に並べる。前の回に無かったプロセスは数えない", () => {
  const before = new Map([
    [1, 100],
    [2, 0],
    [3, 0],
  ])
  const now = [
    { pid: 1, comm: "go", ticks: 5100, cwd: "/t/feat-work6" }, // 5 秒で 5000 刻み（1 刻みは 1/100 秒）= 10 スレッド分の 1000%
    { pid: 2, comm: "chrome", ticks: 2500, cwd: "/w/main-queue/e2e" }, // 500%
    { pid: 3, comm: "bun", ticks: 1000, cwd: "/w/main-queue" }, // 200%
    { pid: 4, comm: "new", ticks: 900, cwd: "/w/main" },
  ]
  const r = cpuShares(before, now, 5000, trees)
  expect(r.worktrees).toEqual([
    { name: "feat-work6", cpu: 1000 },
    { name: "main-queue", cpu: 700 },
  ])
  expect(r.top.map(p => p.pid)).toEqual([1, 2, 3])
})

const t0 = Date.parse("2026-12-03T15:00:00Z")
const ran = (key: string, start: number, ms: number, passed = true): Ran => ({
  key,
  where: `${key}.spec.ts:1`,
  start: t0 + start,
  ms,
  passed,
})

test("通った回の所要時間の中央値。3 回より少ない物は入れない", () => {
  const m = medians([
    [ran("a", 0, 1000), ran("b", 0, 500)],
    [ran("a", 0, 3000), ran("b", 0, 700)],
    [ran("a", 0, 2000), ran("b", 0, 9000, false)],
  ])
  expect(m.get("a")).toBe(2000)
  expect(m.has("b")).toBe(false)
})

test("間に始まった通ったテストの遅れは、所要時間の和の中央値の和に対する倍率。比べる物が少なければ測らない", () => {
  const base = new Map([
    ["a", 1000],
    ["b", 1000],
    ["c", 1000],
  ])
  const run = [ran("a", 0, 3000), ran("b", 10_000, 5000), ran("c", 60_000, 1000), ran("a", 12_000, 99_000, false)]
  expect(slowdown(run, base, t0, t0 + 20_000)).toBe(4)
  expect(slowdown(run, base, t0 + 50_000, t0 + 70_000)).toBeUndefined()
})

const sample = (at: number, worktrees: Sample["worktrees"]): Sample => ({
  at: new Date(t0 + at).toISOString(),
  load: 1,
  worktrees,
  top: [],
})

test("重かった worktree は、間の記録の平均で多い順に 3 つ", () => {
  const samples = [
    sample(0, [{ name: "q", cpu: 400 }]),
    sample(5000, [
      { name: "q", cpu: 200 },
      { name: "w6", cpu: 1200 },
    ]),
    sample(60_000, [{ name: "w2", cpu: 5000 }]),
  ]
  expect(busiest(samples, t0, t0 + 10_000)).toEqual([
    { name: "w6", cpu: 600 },
    { name: "q", cpu: 300 },
  ])
})

test("落ちたテストの一言は、前後 20 秒の遅れと重かった所。分からない物は書かず、どちらも無ければ空", () => {
  const base = new Map([
    ["a", 1000],
    ["b", 1000],
  ])
  const run = [ran("a", 0, 3000), ran("b", 5000, 3000), ran("x", 10_000, 27_000, false)]
  const samples = [sample(10_000, [{ name: "feat-work6", cpu: 900 }])]
  expect(loadNote("x.spec.ts:1", run, base, samples)).toBe("（遅れ 3.0 倍。重かった所 feat-work6 900%）")
  expect(loadNote("x.spec.ts:1", run, base, [])).toBe("（遅れ 3.0 倍）")
  expect(loadNote("x.spec.ts:1", run, new Map(), [])).toBe("")
  expect(loadNote("none.spec.ts:1", run, base, samples)).toBe("")
})

test("playwright の json の報告から、テストごとのはじめの回を読む", () => {
  const json = JSON.stringify({
    suites: [
      {
        suites: [
          {
            specs: [
              {
                title: "t",
                file: "a.spec.ts",
                line: 3,
                tests: [
                  {
                    projectName: "screen",
                    results: [{ status: "failed", startTime: "2026-12-03T15:00:00.000Z", duration: 5 }],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  expect(ranOf(json)).toEqual([{ key: "screen|a.spec.ts|t", where: "a.spec.ts:3", start: t0, ms: 5, passed: false }])
  expect(ranOf("not json")).toEqual([])
})

test("メモリは、MemAvailable を MB で読み、RSS を worktree ごとに足して多い順に並べる", () => {
  expect(parseMemAvailable("MemTotal: 100 kB\nMemAvailable:    2097152 kB\n")).toBe(2048)
  expect(parseMemAvailable("nothing")).toBeUndefined()
  const p = (cwd: string, rssMB?: number) => ({ pid: 1, comm: "x", ticks: 0, cwd, rssMB })
  expect(
    memShares([p("/w/main", 100), p("/t/feat-work6/web", 300), p("/t/feat-work6", 50), p("/w/main")], trees),
  ).toEqual([
    { name: "feat-work6", mb: 350 },
    { name: "main", mb: 100 },
  ])
})

test("落ちたテストの一言に、前後 20 秒の機械のメモリの空きの最小を添える", () => {
  const run = [ran("x", 10_000, 1000, false)]
  const samples = [
    { ...sample(10_000, []), memAvailMB: 3072 },
    { ...sample(11_000, []), memAvailMB: 1536 },
  ]
  expect(loadNote("x.spec.ts:1", run, new Map(), samples)).toBe("（メモリの空き 最小 1.5GB）")
})
