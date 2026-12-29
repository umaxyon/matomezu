import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { git, isAncestor, mainWorktree } from "../../scripts/git-main"
import {
  type Addressee,
  advance,
  commitTree,
  ensureIntegration,
  glossaryMessage,
  INTEGRATION_REF,
  integrateMessage,
  mergeTree,
  refOf,
  requestInMain,
} from "../../scripts/integration"
import { e2eStep, HISTORY, queueDir, type Step, unreadFailure } from "../../scripts/merge-queue"
import { enterDirect } from "../../scripts/merge-request"
import { drain } from "../../scripts/merge-runner"
import { isFullyTested } from "../../scripts/release/version"
import { place, queued, removeQueued } from "../../scripts/request-store"
import {
  type Failure,
  goCut,
  goFailures,
  identify,
  type StepResult,
  typecheckFailures,
} from "../../scripts/step-failures"
import {
  MANAGER,
  mainOf,
  once,
  RETRY_MINUTES,
  relaunchCmd,
  sentOf,
  sortFailures,
  type TesterOptions,
  testerScripts,
  unplacedReport,
} from "../../scripts/tester"
import { bisect, type Probe, probeIn } from "../../scripts/tester-bisect"
import {
  ALIVE_MINUTES,
  beatAlive,
  countFlaky,
  DEADLINE_HOURS,
  DEADLINE_STACK,
  deadlineOf,
  knownFailures,
  OWNERLESS_HOURS,
  overdue,
  ownerlessDeadline,
  type TesterState,
  testerStopped,
  trackOwnerless,
} from "../../scripts/tester-state"

// 一時のリポジトリで git を何十回も呼ぶので、既定を延ばす
setDefaultTimeout(30_000)

// ロックは flock、push は timeout コマンドで流す（どちらかの無い所では、テスターを流すテストを飛ばす）
const noFlock = !Bun.which("flock") || !Bun.which("timeout")

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

// points の各地点で、落ちるテストの表から落ちた物を返す作り物
const fakeProbe =
  (fails: Record<string, string[]>, calls: string[] = []): Probe =>
  async (point, keys) => {
    calls.push(point)
    return new Set(keys.filter(k => (fails[point] ?? []).includes(k)))
  }

test("半分ずつ流し、テストごとにはじめて落ちたマージを決める", async () => {
  const points = ["p0", "p1", "p2", "p3", "p4"]
  // x は p1 から、y は p3 から落ちる
  const fails = { p1: ["x"], p2: ["x"], p3: ["x", "y"], p4: ["x", "y"] }
  const calls: string[] = []
  const r = await bisect("base", points, ["x", "y"], fakeProbe(fails, calls))
  expect([...r.culprits]).toEqual([
    ["p1", ["x"]],
    ["p3", ["y"]],
  ])
  expect(r.undecided).toEqual([])
  // 全部を流し直さず、地点ごとに落ちたテストだけ（先頭 p4 は流さない）
  expect(calls).not.toContain("p4")
})

test("はじめのマージで落ち、main でも落ちる物は決めずに返す", async () => {
  const r = await bisect("base", ["p0", "p1"], ["x"], fakeProbe({ base: ["x"], p0: ["x"], p1: ["x"] }))
  expect(r.culprits.size).toBe(0)
  expect(r.undecided).toEqual([{ keys: ["x"], why: "main でも落ちる（main の側か環境）" }])
  const ok = await bisect("base", ["p0", "p1"], ["x"], fakeProbe({ p0: ["x"], p1: ["x"] }))
  expect([...ok.culprits]).toEqual([["p0", ["x"]]])
})

test("決めた所で流し直すと通る物は決めずに返し、流しきれなかった物は落ちとせず unrun に返す", async () => {
  let n = 0
  // p1 で 1 回目は落ち、2 回目（決めた所で流し直す）は通る
  const flaky: Probe = async (point, keys) => new Set(point === "p1" && n++ === 0 ? keys : point === "p2" ? keys : [])
  const r = await bisect("base", ["p0", "p1", "p2"], ["x"], flaky)
  expect(r.culprits.size).toBe(0)
  expect(r.undecided).toEqual([{ keys: ["x"], why: "p1 で流し直すと通った（揺れの疑い）" }])
  const stop = { unrun: "メモリの上限（12GB）を超えたので止められた", step: "go", log: "/l" }
  const stopped = await bisect("base", ["p0", "p1", "p2"], ["x"], async () => stop)
  expect(stopped.culprits.size).toBe(0)
  expect(stopped.undecided).toEqual([])
  expect(stopped.unrun).toEqual([{ keys: ["x"], step: "go", why: stop.unrun, log: "/l" }])
  // main で流しきれなければ、main でも落ちるとは決めない
  const atBase = await bisect("base", ["p0", "p1"], ["x"], async point => (point === "base" ? stop : new Set(["x"])))
  expect(atBase.undecided).toEqual([])
  expect(atBase.unrun.map(u => u.keys)).toEqual([["x"]])
})

test("期限は、決めてから決まった時間か、上に決まった数の、別のチケットの頼みが積まれたら", () => {
  const red = { merge: "m", failures: [], decidedAt: "2026-12-06T00:00:00.000Z", logs: "/l" }
  const req = (sha: string, ticket = "M-0002") => ({
    sha,
    parents: ["a", "b"],
    addressee: { ticket, workroom: "w", branch: "b" },
  })
  const mine: Addressee = { ticket: "M-0001", workroom: "w", branch: "a" }
  // 同じチケットの直しと revert は数えない。チケットの無い頼みは、どれとも同じでない
  const d = deadlineOf(red, [req("1"), req("2", "M-0001"), { sha: "r", parents: ["a"], reverts: "x" }], mine)
  expect(deadlineOf(red, [req("3", "none")], { ...mine, ticket: "none" }).stacked).toBe(1)
  expect(d).toEqual({ at: "2026-12-06T02:00:00.000Z", stacked: 1, k: DEADLINE_STACK })
  expect(DEADLINE_HOURS).toBe(2)
  expect(overdue(d, new Date("2026-12-06T01:59:59Z"))).toBe(false)
  expect(overdue(d, new Date("2026-12-06T02:00:00Z"))).toBe(true)
  expect(overdue({ ...d, stacked: DEADLINE_STACK }, new Date("2026-12-06T00:00:00Z"))).toBe(true)
})

test("宛先は頼んだワークルームで、チケットの無い頼みと頼みでないコミットは main_manager", () => {
  const a: Addressee = { ticket: "M-0001", workroom: "sub1_work", branch: "b" }
  expect(sentOf({ sha: "m", parents: ["a", "b"], addressee: a }).to).toBe("sub1_work")
  expect(sentOf({ sha: "m", parents: ["a", "b"], addressee: { ...a, ticket: "none" } }).to).toBe(MANAGER)
  expect(sentOf({ sha: "m", parents: ["a"] }).to).toBe(MANAGER)
})

test("流し直して通った物は揺れ、ほかは本物。流しきれなかった段は落ちとせず unrun に分ける", () => {
  const f = (step: string, title: string): Failure => ({ step, where: "w", title })
  const results: StepResult[] = [
    { step: "lint", ok: false, failures: [f("lint", "format x")], log: "", rerun: "none" },
    { step: "typecheck", ok: false, failures: [], log: "/t", rerun: "none", unrun: "落ちたが、落ちたテストを読めない" },
    { step: "unit", ok: false, failures: [f("unit", "t1")], log: "", rerun: "failed" },
    { step: "go", ok: false, failures: [f("go", "TestX")], log: "", rerun: "passed" },
    { step: "e2e", ok: true, failures: [], log: "", rerun: "none" },
    // 落ちたのに落ちた物も理由も無い結果も、流しきれなかったとする
    { step: "go", ok: false, failures: [], log: "/g", rerun: "none" },
  ]
  const { real, flaky, unrun } = sortFailures(results)
  expect([...real.keys()]).toEqual(["lint: w format x", "unit: w t1"])
  expect(flaky).toEqual([f("go", "TestX")])
  expect(unrun).toEqual([
    { step: "typecheck", why: "落ちたが、落ちたテストを読めない", log: "/t" },
    { step: "go", why: "落ちたが、落ちたテストを読めない", log: "/g" },
  ])
})

test("同じテストが 2 回揺れたら回し、数を 0 に戻す", () => {
  const s: TesterState = { red: [], mainSide: [], flaky: {} }
  const x: Failure = { step: "go", where: "p", title: "TestX" }
  expect(countFlaky(s, [x])).toEqual([])
  expect(countFlaky(s, [x])).toEqual([x])
  expect(s.flaky).toEqual({})
  // 行がずれても同じテストとして数える
  const e2e = (line: number): Failure => ({ step: "e2e", where: `a.spec.ts:${line}`, title: "x" })
  expect(countFlaky(s, [e2e(322)])).toEqual([])
  expect(countFlaky(s, [e2e(341)])).toEqual([e2e(341)])
})

// main・integration・origin を持つ一時のリポジトリ。テストは作り物で、地点の木に bad-<名前> のファイルがあれば unit の <名前> が落ちる
function testerRepo() {
  const root = mkdtempSync(join(tmpdir(), "tester-"))
  dirs.push(root)
  const main = join(root, "main")
  const origin = join(root, "origin.git")
  execFileSync("git", ["init", "-q", "-b", "main", main])
  execFileSync("git", ["init", "-q", "--bare", origin])
  git(main, "config", "user.name", "t")
  git(main, "config", "user.email", "t@example.com")
  git(main, "remote", "add", "origin", origin)
  writeFileSync(join(main, "a.txt"), "a\n")
  mkdirSync(join(main, "docs"))
  mkdirSync(join(main, ".claude"))
  writeFileSync(join(main, "docs/a.md"), "a\n")
  writeFileSync(join(main, ".claude/shiteki-kaizen.md"), "a\n")
  git(main, "add", "-A")
  git(main, "commit", "-q", "-m", "a")
  ensureIntegration(main)
  let n = 0
  // ticket を渡さなければ、頼みごとに別のチケット
  const request = (name: string, file: string, ticket = `M-${String(n + 1).padStart(4, "0")}`) => {
    const tip = refOf(main, INTEGRATION_REF) ?? ""
    git(main, "checkout", "-q", "-b", name, tip)
    writeFileSync(join(main, file), `${n++}\n`)
    git(main, "add", file)
    git(main, "commit", "-q", "-m", name)
    const sha = git(main, "rev-parse", "HEAD")
    git(main, "checkout", "-q", "main")
    const m = mergeTree(main, tip, sha)
    if (m.kind !== "clean") throw new Error("conflict")
    const a: Addressee = { ticket, workroom: `${name}_work`, branch: name }
    const merge = commitTree(main, m.tree, [tip, sha], integrateMessage(a, sha))
    advance(main, merge, tip)
    return merge
  }
  // テストの読まない md だけの頼みを、integration と一緒に main にも置く
  const direct = async (name: string, file: string, text: string, ticket = `M-${String(n + 1).padStart(4, "0")}`) => {
    n++
    const tip = refOf(main, INTEGRATION_REF) ?? ""
    git(main, "checkout", "-q", "-b", name, tip)
    writeFileSync(join(main, file), text)
    git(main, "commit", "-q", "-am", name)
    const sha = git(main, "rev-parse", "HEAD")
    git(main, "checkout", "-q", "main")
    const m = mergeTree(main, tip, sha)
    if (m.kind !== "clean") throw new Error("conflict")
    const merged = commitTree(main, m.tree, [tip, sha], "merged")
    return enterDirect(main, main, tip, merged, name, sha, { ticket, workroom: `${name}_work`, branch: name })
  }
  const o: TesterOptions = {
    main,
    queue: join(root, "queue"),
    addr: "127.0.0.1:0",
    logs: queueDir(join(main, ".git")),
    rebuild: false,
    push: true,
    pollMs: 10,
  }
  const failing = (queue: string) =>
    ["x", "y"].filter(
      name =>
        existsSync(join(queue, `bad-${name}`)) ||
        readFileSync(join(queue, "docs/a.md"), "utf8").includes(`bad-${name}`),
    )
  // bad-lint があれば、lint が落ちて unit は流れない（testAll が軽い段の落ちで止まるのと同じ）。
  // stopped があれば、typecheck が止められて流しきれない（stopped の中身が流しきれない回の数。回ごとに 1 つ減らす）
  const fakeTest = async (queue: string): Promise<StepResult[]> => {
    const stopFile = join(root, "stopped")
    const stops = existsSync(stopFile) ? Number(readFileSync(stopFile, "utf8")) : 0
    if (stops > 0) {
      writeFileSync(stopFile, String(stops - 1))
      return [
        {
          step: "typecheck",
          ok: false,
          failures: [],
          log: "/t",
          rerun: "none",
          unrun: "シグナル SIGKILL で止められた",
        },
      ]
    }
    if (existsSync(join(queue, "bad-lint")))
      return [
        { step: "lint", ok: false, failures: [{ step: "lint", where: "l.ts", title: "bad" }], log: "", rerun: "none" },
      ]
    const names = failing(queue)
    return [
      {
        step: "unit",
        ok: names.length === 0,
        failures: names.map(t => ({ step: "unit", where: "t.test.ts", title: t })),
        log: "",
        rerun: names.length === 0 ? "none" : "failed",
      },
    ]
  }
  const fakeProbeOf = (queue: string) => async (point: string, keys: string[]) => {
    git(queue, "checkout", "-q", "-f", "--detach", point)
    const names = failing(queue)
    const lint = existsSync(join(queue, "bad-lint"))
    return new Set(keys.filter(k => (k === "lint: l.ts bad" && lint) || names.some(t => k === `unit: t.test.ts ${t}`)))
  }
  const history = () => readFileSync(join(o.logs, HISTORY), "utf8").trim().split("\n")
  const deps = (at?: Date) => ({
    test: fakeTest,
    steps: ["unit"],
    probeOf: fakeProbeOf,
    uncapped: (): string | undefined => undefined,
    ...(at ? { now: () => at } : {}),
  })
  // 先頭が動いた回は、テストの前に integrated だけを書き出す
  const integrated = async (at?: Date) => {
    const r = await once(o, deps(at))
    expect(r.kind).toBe("integrated")
    return r.integrated.map(s => s.merge)
  }
  // 次の n 回の全部のテストを、流しきれなかった回にする
  const stopNext = (n: number) => writeFileSync(join(root, "stopped"), String(n))
  return { main, origin, o, request, direct, deps, integrated, history, stopNext }
}

test.skipIf(noFlock)("通れば main を integration の先頭まで進めて push し、入った頼みを返す", async () => {
  const r = testerRepo()
  const m1 = r.request("b1", "b1.txt")
  const m2 = r.request("b2", "b2.txt")
  expect(await r.integrated()).toEqual([m1, m2])
  expect(git(r.main, "rev-parse", "main")).not.toBe(m2)
  const report = await once(r.o, r.deps())
  expect(report.kind).toBe("passed")
  expect(git(r.main, "rev-parse", "main")).toBe(m2)
  expect(git(r.origin, "rev-parse", "main")).toBe(m2)
  expect(report.integrated).toEqual([])
  expect(report.entered?.map(s => [s.merge, s.to])).toEqual([
    [m1, "b1_work"],
    [m2, "b2_work"],
  ])
  expect(r.history().at(-1)?.split("\t").slice(3)).toEqual(["main", "2 件"])
})

test.skipIf(noFlock)(
  "落ちたら落としたマージと宛先を返して main を止め、期限を過ぎれば戻し、戻った回は赤い時間の終わりを残す",
  async () => {
    const r = testerRepo()
    const m1 = r.request("b1", "b1.txt")
    const m2 = r.request("b2", "bad-x")
    const m3 = r.request("b3", "b3.txt")
    const t0 = new Date("2026-12-06T00:00:00Z")
    expect(await r.integrated(t0)).toEqual([m1, m2, m3])
    const failed = await once(r.o, r.deps(t0))
    expect(failed.kind).toBe("failed")
    expect(failed.culprits?.map(c => [c.merge, c.to, c.failures.map(f => f.title)])).toEqual([[m2, "b2_work", ["x"]]])
    expect(failed.culprits?.[0]?.deadline).toEqual({ at: "2026-12-06T02:00:00.000Z", stacked: 1, k: DEADLINE_STACK })
    expect(git(r.main, "rev-parse", "main")).not.toBe(m3)
    // merge-request.ts の確かめは、この落ちを数えない
    expect(knownFailures(join(r.main, ".git")).map(f => f.title)).toEqual(["x"])

    // 期限を過ぎれば、integration で戻す
    const later = new Date(t0.getTime() + DEADLINE_HOURS * 3600_000)
    const reverted = await once(r.o, r.deps(later))
    expect(reverted.kind).toBe("reverted")
    expect(reverted.reverted?.map(x => [x.merge, x.to])).toEqual([[m2, "b2_work"]])
    expect(reverted.integrated).toEqual([])
    const revert = refOf(r.main, INTEGRATION_REF) ?? ""
    expect(reverted.reverted?.[0]?.revert).toBe(revert)
    expect(git(r.origin, "rev-parse", "integration")).toBe(revert)

    // 戻した先頭は通り、main が進む
    const passed = await once(r.o, r.deps(later))
    expect(passed.kind).toBe("passed")
    expect(git(r.main, "rev-parse", "main")).toBe(revert)
    const kinds = r.history().map(l => l.split("\t")[3])
    expect(kinds).toEqual(["red", "reverted", "green", "main"])
  },
)

test.skipIf(noFlock)(
  "落ちたままの間は、同じチケットの直しが列から無くなるまでテストを始めず、片付け役はその直しを先に入れる",
  async () => {
    const r = testerRepo()
    const common = join(r.main, ".git")
    const t0 = new Date("2026-12-06T00:00:00Z")
    r.request("b1", "bad-x", "M-0009")
    await r.integrated(t0)
    expect((await once(r.o, r.deps(t0))).kind).toBe("failed")
    const queue = (ticket: string, at: number) => {
      const q = {
        id: `${at}-${ticket}`,
        branch: ticket,
        sha: String(at).repeat(40),
        worktree: "/w",
        at: new Date(at).toISOString(),
        addressee: { ticket, workroom: "w", branch: ticket },
      }
      place(common, q, () => false)
      return q
    }
    const other = queue("M-0002", 1)
    const fix = queue("M-0009", 2)

    // 直しの前に別の頼みが入っても、直しが並んでいる間は待つ
    r.request("b2", "b2.txt")
    let waits = 0
    const sleep = async () => {
      if (++waits === 3) removeQueued(common, fix.id)
    }
    expect((await once(r.o, { ...r.deps(t0), sleep })).kind).toBe("integrated")
    expect(waits).toBe(3)
    // 直しでない頼みは待たない
    expect(queued(common).map(q => q.id)).toEqual([other.id])
    expect((await once(r.o, { ...r.deps(t0), sleep })).kind).toBe("failed")
    expect(waits).toBe(3)

    // 片付け役は、先に並んだ頼みより直しを先に入れる
    place(common, fix, () => false)
    const order: string[] = []
    await drain(r.main, r.main, async (_dir, _main, branch) => {
      order.push(branch)
      return { kind: "failed", lines: [] }
    })
    expect(order).toEqual(["M-0009", "M-0002"])

    // 直しが並んだままでも、期限が来れば戻す
    place(common, fix, () => false)
    const later = new Date(t0.getTime() + DEADLINE_HOURS * 3600_000)
    expect((await once(r.o, r.deps(later))).kind).toBe("reverted")
  },
)

test.skipIf(noFlock)("main が integration の外で動いたら止める", async () => {
  const r = testerRepo()
  r.request("b1", "b1.txt")
  writeFileSync(join(r.main, "m.txt"), "m\n")
  git(r.main, "add", "m.txt")
  git(r.main, "commit", "-q", "--no-verify", "-m", "outside")
  const report = await once(r.o, r.deps())
  expect(report.kind).toBe("main-side")
  expect(report.why).toStartWith("main が integration の祖先でない")
})

test.skipIf(noFlock)("main を fast-forward できなければ、次の回に同じ先頭をまた流して進める", async () => {
  const r = testerRepo()
  const m1 = r.request("b1", "b1.txt")
  await r.integrated()
  writeFileSync(join(r.main, "a.txt"), "dirty\n")
  const blocked = await once(r.o, r.deps())
  expect(blocked.kind).toBe("main-side")
  expect(blocked.why).toBe("main の worktree の追跡するファイルに未コミットがある")
  git(r.main, "checkout", "-q", "--", "a.txt")
  const passed = await once(r.o, r.deps())
  expect(passed.kind).toBe("passed")
  expect(git(r.main, "rev-parse", "main")).toBe(m1)
})

test.skipIf(noFlock)("結果の無い段があれば、流れた段が揺れただけでも main を進めず、そろえば進める", async () => {
  const r = testerRepo()
  const m1 = r.request("b1", "b1.txt")
  const t0 = new Date("2026-12-06T00:00:00Z")
  await r.integrated(t0)
  const before = git(r.main, "rev-parse", "main")
  const flaky: Failure = { step: "unit", where: "t.test.ts", title: "x" }
  const unit: StepResult = { step: "unit", ok: false, failures: [flaky], log: "", rerun: "passed" }
  const e2e: StepResult = { step: "e2e", ok: true, failures: [], log: "", rerun: "none" }
  const deps = (results: StepResult[], at: Date) => ({
    ...r.deps(at),
    steps: ["unit", "e2e"],
    test: async () => results,
  })
  const short = await once(r.o, deps([unit], t0))
  expect(short.kind).toBe("unrun")
  expect(short.unrun?.map(u => u.step)).toEqual(["e2e"])
  expect(short.flaky).toEqual([flaky])
  expect(git(r.main, "rev-parse", "main")).toBe(before)
  const whole = await once(r.o, deps([unit, e2e], new Date(t0.getTime() + (RETRY_MINUTES + 1) * 60_000)))
  expect(whole.kind).toBe("passed")
  expect(git(r.main, "rev-parse", "main")).toBe(m1)
})

test.skipIf(noFlock)(
  "前から落ちている e2e のテストの行がずれても、新しい落ちにせず、red の行を今の物に替え、通れば消す",
  async () => {
    const r = testerRepo()
    const m1 = r.request("b1", "b1.txt")
    const t0 = new Date("2026-12-06T00:00:00Z")
    await r.integrated(t0)
    const at = (line: number): Failure => ({ step: "e2e", where: `a.spec.ts:${line}`, title: "x" })
    const probed: string[] = []
    const deps = (fails: Failure[]) => ({
      ...r.deps(t0),
      steps: ["e2e"],
      test: async (): Promise<StepResult[]> => [
        {
          step: "e2e",
          ok: fails.length === 0,
          failures: fails,
          log: "",
          rerun: fails.length === 0 ? "none" : "failed",
        },
      ],
      probeOf: () => async (point: string, keys: string[]) => {
        probed.push(point)
        return new Set(point === m1 ? keys : [])
      },
    })
    const first = await once(r.o, deps([at(322)]))
    expect(first.culprits?.map(c => c.merge)).toEqual([m1])
    probed.length = 0
    r.request("b2", "b2.txt")
    await r.integrated(t0)
    const shifted = await once(r.o, deps([at(341)]))
    expect(shifted.culprits).toBeUndefined()
    expect(probed).toEqual([])
    expect(shifted.red?.map(c => [c.merge, c.failures])).toEqual([[m1, [at(341)]]])
    r.request("b3", "b3.txt")
    await r.integrated(t0)
    expect((await once(r.o, deps([]))).kind).toBe("passed")
    expect(knownFailures(join(r.main, ".git"))).toEqual([])
  },
)

test.skipIf(noFlock)("落ちの段が流れなかった回（軽い段が落ちた）は、前からの red を直ったとしない", async () => {
  const r = testerRepo()
  r.request("b1", "b1.txt")
  const m2 = r.request("b2", "bad-x")
  const t0 = new Date("2026-12-06T00:00:00Z")
  await r.integrated(t0)
  expect((await once(r.o, r.deps(t0))).kind).toBe("failed")
  const m3 = r.request("b3", "bad-lint")
  await r.integrated(t0)
  const report = await once(r.o, r.deps(t0))
  expect(report.kind).toBe("failed")
  expect(report.culprits?.map(c => [c.merge, c.failures.map(f => f.step)])).toEqual([[m3, ["lint"]]])
  expect(report.red?.map(c => c.merge)).toEqual([m2])
  expect(
    knownFailures(join(r.main, ".git"))
      .map(f => f.step)
      .sort(),
  ).toEqual(["lint", "unit"])
})

test.skipIf(noFlock)(
  "用語集の書き出しは、落としたマージに決めず、上に積まれていてもテストする先頭にせず、次の頼みと main に入る",
  async () => {
    const r = testerRepo()
    const exported = () => {
      const tip = refOf(r.main, INTEGRATION_REF) ?? ""
      const made = commitTree(r.main, git(r.main, "rev-parse", `${tip}^{tree}`), [tip], glossaryMessage)
      advance(r.main, made, tip)
      return made
    }
    const t0 = new Date("2026-12-06T00:00:00Z")
    const first = exported()
    const m1 = r.request("b1", "bad-x")
    exported()
    expect(await r.integrated(t0)).toEqual([m1])
    const failed = await once(r.o, r.deps(t0))
    expect(failed.culprits?.map(c => c.merge)).toEqual([m1])
    // 戻すと、書き出しは残る
    const later = new Date(t0.getTime() + DEADLINE_HOURS * 3600_000)
    expect((await once(r.o, r.deps(later))).kind).toBe("reverted")
    const revert = refOf(r.main, INTEGRATION_REF) ?? ""
    exported()
    expect((await once(r.o, r.deps(later))).kind).toBe("passed")
    expect(git(r.main, "rev-parse", "main")).toBe(revert)
    expect(git(r.main, "merge-base", "main", first)).toBe(first)
  },
)

test.skipIf(noFlock)(
  "メモリの上限を掛けられない事は、テストの前の書き出しに 1 度だけ載り、直ってまた起きれば載る。テストは流す",
  async () => {
    const r = testerRepo()
    const round = async (why?: string) => {
      const report = await once(r.o, { ...r.deps(), uncapped: () => why })
      return [report.kind, report.uncapped]
    }
    r.request("b1", "b1.txt")
    expect(await round("bus")).toEqual(["integrated", "bus"])
    expect(await round("bus")).toEqual(["passed", undefined])
    r.request("b2", "b2.txt")
    expect(await round()).toEqual(["integrated", undefined])
    expect(await round("bus")).toEqual(["passed", "bus"])
  },
)

test("bisect で bun install が落ちた所は、決めずに unrun に返す", async () => {
  const r = await bisect("base", ["p0", "p1", "p2"], ["x"], async () => ({
    unrun: "bun install が落ちた",
    step: "install",
    log: "/i",
  }))
  expect(r.culprits.size).toBe(0)
  expect(r.undecided).toEqual([])
  expect(r.unrun).toEqual([{ keys: ["x"], step: "install", why: "bun install が落ちた", log: "/i" }])
})

test.skipIf(noFlock)(
  "流しきれなかった回は覚えず main を進めず、時刻をおいて同じ先頭を流し直す。通れば main を進める",
  async () => {
    const r = testerRepo()
    const m1 = r.request("b1", "b1.txt")
    const t0 = new Date("2026-12-06T00:00:00Z")
    await r.integrated(t0)
    r.stopNext(1)
    const first = await once(r.o, r.deps(t0))
    expect(first.kind).toBe("unrun")
    expect(first.unrun).toEqual([{ step: "typecheck", why: "シグナル SIGKILL で止められた", log: "/t" }])
    expect(knownFailures(join(r.main, ".git"))).toEqual([])
    expect(git(r.main, "rev-parse", "main")).not.toBe(m1)
    // 流し直す時刻の前は待つ（作り物の時計は進まないので、sleep で時刻を進める）
    let now = t0
    const slept: number[] = []
    const report = await once(r.o, {
      ...r.deps(),
      now: () => now,
      sleep: async ms => {
        slept.push(ms)
        now = new Date(now.getTime() + 60_000)
      },
    })
    expect(slept.length).toBeGreaterThan(0)
    expect(now.getTime() - t0.getTime()).toBeGreaterThanOrEqual(RETRY_MINUTES * 60_000)
    expect(report.kind).toBe("passed")
    expect(git(r.main, "rev-parse", "main")).toBe(m1)
  },
)

test.skipIf(noFlock)(
  "持ち主の居ない落ちが期限を過ぎたら、待っている間でも overdue を 1 度だけ出し、変わったテスターのスクリプトを添える",
  async () => {
    const r = testerRepo()
    r.request("b1", "b1.txt")
    // テスターのスクリプトを直した頼み
    mkdirSync(join(r.main, "scripts"))
    r.request("b2", "scripts/tester.ts")
    const t0 = new Date("2026-12-06T00:00:00Z")
    await r.integrated(t0)
    r.stopNext(100)
    expect((await once(r.o, r.deps(t0))).kind).toBe("unrun")
    const late = new Date(t0.getTime() + OWNERLESS_HOURS * 3600_000)
    const due = await once(r.o, r.deps(late))
    expect(due.kind).toBe("overdue")
    expect(due.overdue?.since).toBe(t0.toISOString())
    expect(due.overdue?.unrun.map(u => u.step)).toEqual(["typecheck"])
    expect(due.overdue?.testerScripts).toEqual(["scripts/tester.ts"])
    // 2 度目は出さず、流し直しに進む。流しきれなかった段と理由が前の回と同じなら、unrun も出さない
    const again = await once(r.o, r.deps(late))
    expect(again.kind).toBe("unrun")
    expect(again.unrun).toBeUndefined()
    expect(r.history().map(l => l.split("\t")[3])).toContain("overdue")
  },
)

test("持ち主の居ない落ちの期限は、1 時間か、main の先に積まれた頼みが red と同じ数", () => {
  const req = (sha: string) => ({
    sha,
    parents: ["a", "b"],
    addressee: { ticket: "M-0001", workroom: "w", branch: "b" },
  })
  const d = ownerlessDeadline("2026-12-06T00:00:00.000Z", [req("1"), req("2"), { sha: "c", parents: ["a"] }])
  expect(OWNERLESS_HOURS).toBe(1)
  expect(d).toEqual({ at: "2026-12-06T01:00:00.000Z", stacked: 2, k: DEADLINE_STACK })
  const s: TesterState = { red: [], mainSide: [], flaky: {} }
  const t = new Date("2026-12-06T00:00:00Z")
  trackOwnerless(s, [{ step: "go", why: "w", log: "l" }], t)
  trackOwnerless(s, [], new Date("2026-12-06T01:00:00Z"))
  expect(s.ownerless).toBeUndefined()
  s.mainSide.push({ step: "unit", where: "w", title: "t" })
  trackOwnerless(s, [], t)
  s.ownerless = { ...(s.ownerless ?? { since: "", unrun: [] }), told: true }
  trackOwnerless(s, [], new Date("2026-12-06T03:00:00Z"))
  expect(s.ownerless).toEqual({ since: t.toISOString(), unrun: [], told: true })
})

test("bisect の地点で、止められた・読めない・bun install が落ちた段は流しきれなかったと返し、読めた誤りは見分けで引く", async () => {
  const q = mkdtempSync(join(tmpdir(), "tester-probe-"))
  dirs.push(q)
  execFileSync("git", ["init", "-q", q])
  // 地点ごとに、typecheck の段が流す c.sh を変える
  const point = (name: string, script: string) => {
    writeFileSync(join(q, "c.sh"), script)
    git(q, "add", "c.sh")
    git(q, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", name)
    return git(q, "rev-parse", "HEAD")
  }
  const hit = point("hit", "echo 'a.ts(1,2): error TS2322: bad'; exit 1")
  const other = point("other", "echo 'b.ts(1,2): error TS2322: bad'; exit 1")
  const unread = point("unread", "exit 1")
  const killed = point("killed", "kill -KILL $$")
  const typecheck: Step = { step: "typecheck", cmd: ["sh", "c.sh"], failures: typecheckFailures }
  const steps = { install: ["true"], light: [typecheck], go: typecheck, e2e: typecheck }
  const f: Failure = { step: "typecheck", where: "a.ts", title: "TS2322: bad" }
  const key = "typecheck: a.ts TS2322: bad"
  const probe = probeIn(q, join(q, "logs"), new Map([[key, f]]), steps)
  expect(await probe(hit, [key])).toEqual(new Set([key]))
  // ほかの誤りだけが読めたら、key は通った
  expect(await probe(other, [key])).toEqual(new Set())
  // テストごとの鍵なのに読めなければ、流しきれなかったとする
  expect(await probe(unread, [key])).toMatchObject({ unrun: "落ちたが、落ちたテストを読めない", step: "typecheck" })
  // Windows の sh の kill -KILL $$ は、シグナルで止まったと返らない
  const signals = process.platform !== "win32"
  if (signals)
    expect(await probe(killed, [key])).toMatchObject({ unrun: "シグナル SIGKILL で止められた", step: "typecheck" })
  // 段の落ち（読めない落ち）の鍵は、段が落ちれば落ち
  const whole = probeIn(q, join(q, "logs"), new Map([["typecheck", unreadFailure("typecheck")]]), steps)
  expect(await whole(unread, ["typecheck"])).toEqual(new Set(["typecheck"]))
  expect(await whole(hit, ["typecheck"])).toEqual(new Set(["typecheck"]))
  if (signals) expect(await whole(killed, ["typecheck"])).toMatchObject({ unrun: "シグナル SIGKILL で止められた" })
  const noInstall = probeIn(q, join(q, "logs"), new Map([[key, f]]), { ...steps, install: ["false"] })
  expect(await noInstall(hit, [key])).toMatchObject({ unrun: "bun install が落ちた", step: "install" })
})

// 地点ごとに c.sh の中身を変える一時のリポジトリと、c.sh を流す段で確かめる Probe
function probeRepo(step: Omit<Step, "cmd">, fs: Failure[]) {
  const q = mkdtempSync(join(tmpdir(), "tester-probe-"))
  dirs.push(q)
  execFileSync("git", ["init", "-q", q])
  const point = (script: string) => {
    writeFileSync(join(q, "c.sh"), script)
    git(q, "add", "c.sh")
    git(q, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "p")
    return git(q, "rev-parse", "HEAD")
  }
  const s: Step = { ...step, cmd: ["sh", "c.sh"] }
  const other: Step = { step: "other", cmd: ["true"], failures: () => [] }
  const at = (name: string) => (s.step === name ? s : other)
  const steps = { install: ["true"], light: [at("unit")], go: at("go"), e2e: at("e2e") }
  const probe = probeIn(q, join(q, "logs"), new Map(fs.map(f => [identify(f), f])), steps)
  return { point, probe, keys: fs.map(identify) }
}

test("bisect の地点に落ちたテストのファイルが無ければ、流さずに落ちていないとする", async () => {
  const f: Failure = { step: "unit", where: "new.test.ts", title: "x" }
  const r = probeRepo({ step: "unit", failures: () => [f], rerun: () => [["false"]], rerunAt: () => [] }, [f])
  expect(await r.probe(r.point("exit 1"), r.keys)).toEqual(new Set())
})

test("bisect の地点で、落ちに無いテストは、テストの外の誤りがあれば流しきれなかったとし、無ければ落ちていないとする", async () => {
  const f: Failure = { step: "unit", where: "a.test.ts", title: "x" }
  // 「落ち <題>」の行を落ち、「外」の行をテストの外の誤りとして読む
  const r = probeRepo(
    {
      step: "unit",
      failures: out => [...out.matchAll(/^落ち (.*)$/gm)].map(m => ({ ...f, title: m[1] ?? "" })),
      complete: out => !/^外$/m.test(out),
      rerun: () => [["sh", "c.sh"]],
      rerunAt: () => [["sh", "c.sh"]],
    },
    [f],
  )
  const unsure = { unrun: "テストの外の誤りで終わり、落ちたテストが流れたかを確かめられない", step: "unit" }
  expect(await r.probe(r.point("echo '落ち y'; exit 1"), r.keys)).toEqual(new Set())
  expect(await r.probe(r.point("echo '落ち y'; echo 外; exit 1"), r.keys)).toMatchObject(unsure)
  // 落ちとして読めた物は、テストの外の誤りがあっても落ち
  expect(await r.probe(r.point("echo '落ち x'; echo 外; exit 1"), r.keys)).toEqual(new Set(r.keys))
})

test("bisect の地点で「No tests found」に終わった e2e は、落ちていないとせず、流しきれなかったとする", async () => {
  const f: Failure = { step: "e2e", where: "a.spec.ts:341", title: "x" }
  const r = probeRepo({ ...e2eStep, memGB: undefined, rerunAt: () => [["sh", "c.sh"]] }, [f])
  const report = '{"suites":[],"errors":[{"message":"Error: No tests found."}],"stats":{"unexpected":0}}'
  const none = r.point(`echo '${report}' > "$PLAYWRIGHT_JSON_OUTPUT_FILE"; exit 1`)
  expect(await r.probe(none, r.keys)).toMatchObject({
    unrun: "テストの外の誤りで終わり、落ちたテストが流れたかを確かめられない",
    step: "e2e",
  })
})

test("bisect の地点で、落ちたテストの Go のパッケージがビルドの落ちや panic で終わりまで流れなければ流しきれなかったとし、ほかのパッケージの落ちなら落ちていないとする", async () => {
  const f: Failure = { step: "go", where: "m/a", title: "TestX" }
  const r = probeRepo(
    { step: "go", failures: goFailures, cut: goCut, rerun: () => [], rerunAt: () => [["sh", "c.sh"]] },
    [f],
  )
  const broken = (pkg: string) => `echo '{"Action":"fail","Package":"${pkg}"}'; exit 1`
  expect(await r.probe(r.point(broken("m/a")), r.keys)).toHaveProperty("unrun")
  expect(await r.probe(r.point(broken("m/b")), r.keys)).toEqual(new Set())
  // ほかのテストの panic で、落ちたテストまで流れなかった
  const panicked = `echo '{"Action":"fail","Package":"m/a","Test":"TestY"}'; ${broken("m/a")}`
  expect(await r.probe(r.point(panicked), r.keys)).toHaveProperty("unrun")
})

test("テスターは、印が無く、テストの枠の外にいて、枠を使えるときだけ、テストの枠で起こし直す", () => {
  const self = ["/bun", "tester.ts", "--poll", "5"]
  const o = { marked: false, inTests: false, ready: () => true }
  const cmd = relaunchCmd(self, o)
  expect(cmd?.slice(0, 5)).toEqual(["systemd-run", "--user", "--scope", "--quiet", "--slice=matomezu-tests.slice"])
  expect(cmd?.slice(-self.length)).toEqual(self)
  expect(relaunchCmd(self, { ...o, marked: true })).toBeUndefined()
  expect(relaunchCmd(self, { ...o, inTests: true })).toBeUndefined()
  expect(relaunchCmd(self, { ...o, ready: () => false })).toBeUndefined()
})

test("動いた時刻の印が無いか、15 分より古ければ、テスターが回っていないとする", () => {
  const common = mkdtempSync(join(tmpdir(), "tester-alive-"))
  dirs.push(common)
  const t = new Date("2026-12-06T00:00:00Z")
  expect(testerStopped(common, t)).toBe("無い")
  beatAlive(common, t)
  expect(testerStopped(common, new Date(t.getTime() + ALIVE_MINUTES * 60_000))).toBeUndefined()
  expect(testerStopped(common, new Date(t.getTime() + ALIVE_MINUTES * 60_000 + 1))).toBe(t.toISOString())
})

test("テスターのスクリプトは、tester.ts から import で辿れる物", () => {
  const root = join(import.meta.dir, "../..")
  const read = (f: string) => (existsSync(join(root, f)) ? readFileSync(join(root, f), "utf8") : undefined)
  const scripts = testerScripts(read)
  expect(scripts).toContain("scripts/tester.ts")
  expect(scripts).toContain("scripts/merge-queue.ts")
  expect(scripts).toContain("scripts/mem-cap.ts")
  // テストを流す worktree で動く物（typecheck.ts）は入らない
  expect(scripts).not.toContain("scripts/typecheck.ts")
  const fake: Record<string, string> = {
    "scripts/tester.ts": 'import { a } from "./a"\nimport { b } from "../lib/b.ts"\nimport x from "node:fs"',
    "scripts/a.ts": 'import { t } from "./tester"',
    "lib/b.ts": "",
  }
  expect(testerScripts(f => fake[f])).toEqual(["lib/b.ts", "scripts/a.ts", "scripts/tester.ts"])
})

test.skipIf(noFlock)(
  "期限を過ぎても戻せなければ stuck を 1 度だけ main_manager に出し、戻し直さず、落ちを決め直さない",
  async () => {
    const r = testerRepo()
    const m1 = r.request("b1", "bad-x")
    // 上の頼みが同じファイルを直したので、b1 を戻すと衝突する
    r.request("b2", "bad-x")
    const t0 = new Date("2026-12-06T00:00:00Z")
    await r.integrated(t0)
    expect((await once(r.o, r.deps(t0))).culprits?.map(c => c.merge)).toEqual([m1])
    const later = new Date(t0.getTime() + DEADLINE_HOURS * 3600_000)
    const stuck = await once(r.o, r.deps(later))
    expect(stuck.kind).toBe("stuck")
    expect(stuck.stuck?.map(c => [c.merge, c.to])).toEqual([[m1, MANAGER]])
    expect(stuck.stuck?.[0]?.why).toStartWith("戻すと衝突する")

    // 次の頼みが入っても、戻し直さず、x を決め直さない（red に残り、確かめも数えない）
    r.request("b3", "b3.txt")
    await r.integrated(later)
    const again = await once(r.o, r.deps(new Date(later.getTime() + 3 * 3600_000)))
    expect(again.kind).toBe("failed")
    expect(again.culprits).toBeUndefined()
    expect(again.red?.map(c => c.merge)).toEqual([m1])
    expect(knownFailures(join(r.main, ".git")).map(f => f.title)).toEqual(["x"])
  },
)

test.skipIf(noFlock)(
  "決められなかった落ちは main の側の落ちとして 1 度だけ出して持ち、確かめでは数えず、先頭で通ったら消す",
  async () => {
    const r = testerRepo()
    r.request("b1", "bad-x")
    await r.integrated()
    // どこで流しても落ちる（main でも落ちる）
    const always = { probeOf: () => async (_point: string, keys: string[]) => new Set(keys) }
    const first = await once(r.o, { ...r.deps(), ...always })
    expect(first.kind).toBe("undecided")
    expect(first.undecided?.map(u => u.why)).toEqual(["main でも落ちる（main の側か環境）"])
    expect(knownFailures(join(r.main, ".git")).map(f => f.title)).toEqual(["x"])

    r.request("b2", "b2.txt")
    await r.integrated()
    const again = await once(r.o, { ...r.deps(), ...always })
    expect(again.kind).toBe("failed")
    expect(again.undecided).toBeUndefined()

    // 直した頼みが入り、先頭で通れば消える
    git(r.main, "checkout", "-q", "-b", "fix", "integration")
    git(r.main, "rm", "-q", "bad-x")
    git(r.main, "commit", "-q", "--no-verify", "-m", "fix")
    const fix = git(r.main, "rev-parse", "HEAD")
    git(r.main, "checkout", "-q", "main")
    const tip = refOf(r.main, INTEGRATION_REF) ?? ""
    const m = mergeTree(r.main, tip, fix)
    if (m.kind !== "clean") throw new Error("conflict")
    const a: Addressee = { ticket: "M-0001", workroom: "fix_work", branch: "fix" }
    advance(r.main, commitTree(r.main, m.tree, [tip, fix], integrateMessage(a, fix)), tip)
    await r.integrated()
    expect((await once(r.o, r.deps())).kind).toBe("passed")
    expect(knownFailures(join(r.main, ".git"))).toEqual([])
  },
)

test.skipIf(noFlock)(
  "期限で戻すときは、落としたマージのあとに同じチケットで入った頼みも新しい方から一緒に戻し、その頼みは期限の数に入れない",
  async () => {
    const r = testerRepo()
    const m1 = r.request("b1", "bad-x", "M-0100")
    const fix = r.request("b1-fix", "fix.txt", "M-0100")
    const m3 = r.request("b3", "b3.txt", "M-0200")
    const t0 = new Date("2026-12-06T00:00:00Z")
    await r.integrated(t0)
    const failed = await once(r.o, r.deps(t0))
    expect(failed.culprits?.map(c => [c.merge, c.deadline.stacked])).toEqual([[m1, 1]])

    const later = new Date(t0.getTime() + DEADLINE_HOURS * 3600_000)
    const reverted = await once(r.o, r.deps(later))
    expect(reverted.kind).toBe("reverted")
    expect(reverted.reverted?.map(x => [x.merge, x.also])).toEqual([[m1, [fix]]])
    const tip = refOf(r.main, INTEGRATION_REF) ?? ""
    const files = git(r.main, "ls-tree", "--name-only", tip).split("\n")
    expect(files).toContain("b3.txt")
    expect(files).not.toContain("bad-x")
    expect(files).not.toContain("fix.txt")
    // 新しい方から戻した（fix の revert が先、m1 の revert が先頭）
    const reverts = git(r.main, "log", "--first-parent", "--format=%s", `${m3}..${tip}`).split("\n")
    expect(reverts).toEqual(["Revert b1 (M-0100)", "Revert b1-fix (M-0100)"])
  },
)

test("main の worktree は、--main が無ければ、どの worktree からでも main を checkout している物を探す。決められなければ理由を返し、落ちない", () => {
  const root = mkdtempSync(join(tmpdir(), "tester-main-"))
  dirs.push(root)
  const main = join(root, "main")
  const side = join(root, "side")
  execFileSync("git", ["init", "-q", "-b", "main", main])
  git(main, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "a")
  git(main, "worktree", "add", "-q", "--detach", side, "HEAD")
  expect(mainWorktree(side)).toBe(git(main, "rev-parse", "--show-toplevel"))
  expect(mainOf(side)).toEqual({ main: git(main, "rev-parse", "--show-toplevel") })
  // 渡された所が main でない（detached）
  expect(mainOf(side, side)).toEqual({
    why: `${side} は main を checkout していない（--main で main の worktree を渡す）`,
  })
  // main を checkout している worktree が無い
  git(main, "checkout", "-q", "--detach")
  expect(mainWorktree(side)).toBeUndefined()
  const placed = mainOf(side)
  expect("why" in placed).toBe(true)
  if ("why" in placed) {
    const r = unplacedReport(side, placed.why, new Date("2026-12-06T00:00:00Z"))
    expect(r).toMatchObject({ kind: "main-side", integration: "", integrated: [], why: placed.why })
  }
})

const mainAt = (r: { main: string }) => git(r.main, "rev-parse", "main")
const tipOf = (r: { main: string }) => refOf(r.main, INTEGRATION_REF) ?? ""
const onMain = (r: { main: string }, file: string) => git(r.main, "show", `main:${file}`)

test.skipIf(noFlock)(
  "先に main に置いた頼みは、差分だけが main に入り、main は integration の祖先のまま。通れば 1 度だけ知らせて追いつく",
  async () => {
    const r = testerRepo()
    const m1 = r.request("b1", "b1.txt")
    const d = await r.direct("d1", ".claude/shiteki-kaizen.md", "case\n")
    expect(d.kind).toBe("merged")
    expect(onMain(r, ".claude/shiteki-kaizen.md")).toBe("case")
    // まだ通していない b1 は main に入らない
    expect(git(r.main, "ls-tree", "--name-only", "main", "b1.txt")).toBe("")
    expect(isAncestor(r.main, mainAt(r), tipOf(r))).toBe(true)
    expect(git(r.origin, "rev-parse", "main")).toBe(mainAt(r))
    // 通すまではリリースできない
    expect(isFullyTested(r.main, mainAt(r), INTEGRATION_REF)).toBe(false)

    const merge = tipOf(r)
    expect(await r.integrated()).toEqual([m1, merge])
    const passed = await once(r.o, r.deps())
    expect(passed.kind).toBe("passed")
    expect(passed.entered?.map(s => s.merge)).toEqual([m1])
    expect(passed.cases).toBe(true)
    expect(mainAt(r)).toBe(merge)
    expect(isFullyTested(r.main, merge, INTEGRATION_REF)).toBe(true)
  },
)

test.skipIf(noFlock)("先に main に置いた頼みが落とせば、落としたマージに決まり、戻すと main からも消える", async () => {
  const r = testerRepo()
  r.request("b1", "b1.txt")
  const t0 = new Date("2026-12-06T00:00:00Z")
  await r.direct("d1", "docs/a.md", "bad-x\n")
  const merge = tipOf(r)
  r.request("b2", "b2.txt")
  await r.integrated(t0)
  const failed = await once(r.o, r.deps(t0))
  expect(failed.kind).toBe("failed")
  expect(failed.culprits?.map(c => [c.merge, c.to])).toEqual([[merge, "d1_work"]])
  const later = new Date(t0.getTime() + DEADLINE_HOURS * 3600_000)
  expect((await once(r.o, r.deps(later))).kind).toBe("reverted")
  expect(onMain(r, "docs/a.md")).toBe("bad-x")
  // 戻した物が main に残る間は、戻し直しを先に置かない
  expect(await r.direct("d2", "docs/a.md", "fixed\n")).toEqual({
    kind: "later",
    why: "戻した頼みが、まだ main に残っている",
  })
  expect((await once(r.o, r.deps(later))).kind).toBe("passed")
  expect(onMain(r, "docs/a.md")).toBe("a")
})

test.skipIf(noFlock)("テストの間に main が先に進んでも、通した分を合わせて main に入れ、次の回で追いつく", async () => {
  const r = testerRepo()
  const m1 = r.request("b1", "b1.txt")
  await r.integrated()
  const deps = r.deps()
  const passed = await once(r.o, {
    ...deps,
    test: async (queue: string) => {
      const steps = await deps.test(queue)
      await r.direct("d1", "docs/a.md", "new\n")
      return steps
    },
  })
  expect(passed.kind).toBe("passed")
  expect(passed.entered?.map(s => s.merge)).toEqual([m1])
  expect(onMain(r, "b1.txt")).toBe("0")
  expect(onMain(r, "docs/a.md")).toBe("new")
  expect(isAncestor(r.main, mainAt(r), tipOf(r))).toBe(true)
  expect(isFullyTested(r.main, mainAt(r), INTEGRATION_REF)).toBe(false)

  // 間に入った頼みは、この回の書き出しに載る
  expect(passed.integrated.map(s => s.to)).toEqual(["d1_work"])

  // 次の回は、先に置いた頼みも含めて流し、main に入ったとは知らせ直さない
  const next = await once(r.o, r.deps())
  expect(next.kind).toBe("passed")
  expect(next.entered ?? []).toEqual([])
  expect(mainAt(r)).toBe(tipOf(r))
})

test.skipIf(noFlock)("main に先に置けない頼みは、何も動かさず理由を返す", async () => {
  const r = testerRepo()
  r.request("b1", "b1.txt", "M-0100")
  const before = [mainAt(r), tipOf(r)]
  // 同じチケットの前の頼みが、まだ main に無い
  expect(await r.direct("d1", "docs/a.md", "x\n", "M-0100")).toEqual({
    kind: "later",
    why: "M-0100 の前の頼みが、まだ main に無い",
  })
  // テストの読むファイル
  expect((await r.direct("d2", "a.txt", "x\n")).kind).toBe("later")
  expect([mainAt(r), tipOf(r)]).toEqual(before)
  // main の worktree に未コミットがある
  writeFileSync(join(r.main, "a.txt"), "dirty\n")
  const tip = tipOf(r)
  const a: Addressee = { ticket: "M-0300", workroom: "w", branch: "b1" }
  const blocked = await enterDirect(r.main, r.main, tip, tip, "b1", git(r.main, "rev-parse", "b1"), a)
  expect(blocked).toEqual({ kind: "later", why: "main の worktree に未コミットの変更がある" })
  git(r.main, "checkout", "-q", "--", "a.txt")
  expect([mainAt(r), tipOf(r)]).toEqual(before)
  // 同じチケットの頼みでも、もう main に置いた物なら待たない
  expect((await r.direct("d3", "docs/a.md", "1\n", "M-0200")).kind).toBe("merged")
  expect((await r.direct("d4", "docs/a.md", "2\n", "M-0200")).kind).toBe("merged")
  expect(onMain(r, "docs/a.md")).toBe("2")
  expect(git(r.origin, "rev-parse", "main")).toBe(mainAt(r))
  expect(git(r.origin, "rev-parse", "integration")).toBe(tipOf(r))
  // 片付け役が結果を書く前に止まっても、main に入った事が分かる
  expect(requestInMain(r.main, "main", git(r.main, "rev-parse", "d4"))).toBe(true)
  expect(requestInMain(r.main, "main", git(r.main, "rev-parse", "b1"))).toBe(false)
})

test.skipIf(noFlock)("main とつないだあとの回で落ちれば、つないだコミットでなく、落とした頼みに決まる", async () => {
  const r = testerRepo()
  r.request("b1", "b1.txt")
  await r.integrated()
  const deps = r.deps()
  const passed = await once(r.o, {
    ...deps,
    test: async (queue: string) => {
      const steps = await deps.test(queue)
      await r.direct("d1", "docs/a.md", "new\n")
      return steps
    },
  })
  expect(passed.kind).toBe("passed")
  const bad = r.request("b2", "bad-x")
  r.request("b3", "b3.txt")
  await r.integrated()
  const failed = await once(r.o, r.deps())
  expect(failed.kind).toBe("failed")
  expect(failed.culprits?.map(c => c.merge)).toEqual([bad])
})
