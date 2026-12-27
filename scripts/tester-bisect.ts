// テスター（tester.ts）が、落ちたテストごとに、はじめて落ちたマージを integration の並びから半分ずつで探す部品
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { git, short } from "./git-main"
import { runFull, STEPS, type Steps, stepCmd, stoppedOf, UNREAD } from "./merge-queue"
import type { Failure } from "./step-failures"
import { keyOf, stepOf, type Unrun } from "./tester-state"

// point でテスト keys を流し、落ちた物を返す。流しきれなければ（止められた・読めない・bun install が落ちた）その理由
export type Probe = (
  point: string,
  keys: string[],
) => Promise<Set<string> | { unrun: string; step: string; log: string }>

// unrun は、流しきれずに決められなかった物（落ちとして覚えない）
type Bisected = {
  culprits: Map<string, string[]>
  undecided: { keys: string[]; why: string }[]
  unrun: (Unrun & { keys: string[] })[]
}

// points は main（base）のあとの first-parent の並び（古い順。最後が先頭で、keys はそこで落ちた）。
// base では keys が通ったとする（前に全部が通った地点）。テストごとに、はじめて落ちた point を決める。
// 決めた point でもう一度流し（通れば揺れの疑い）、はじめの point なら base でも流す（落ちれば main でも落ちる）
export async function bisect(base: string, points: string[], keys: string[], probe: Probe): Promise<Bisected> {
  const found = new Map<number, string[]>()
  const undecided: Bisected["undecided"] = []
  const unrun: Bisected["unrun"] = []
  const search = async (lo: number, hi: number, ks: string[]): Promise<void> => {
    if (ks.length === 0) return
    if (hi - lo === 1) {
      found.set(hi, [...(found.get(hi) ?? []), ...ks])
      return
    }
    const mid = Math.floor((lo + hi) / 2)
    const r = await probe(points[mid] ?? "", ks)
    if (!(r instanceof Set)) {
      unrun.push({ keys: ks, step: r.step, why: r.unrun, log: r.log })
      return
    }
    await search(
      lo,
      mid,
      ks.filter(k => r.has(k)),
    )
    await search(
      mid,
      hi,
      ks.filter(k => !r.has(k)),
    )
  }
  await search(-1, points.length - 1, keys)
  const culprits = new Map<string, string[]>()
  for (const [i, ks] of [...found].sort((a, b) => a[0] - b[0])) {
    const point = points[i] ?? ""
    const again = await probe(point, ks)
    if (!(again instanceof Set)) {
      unrun.push({ keys: ks, step: again.step, why: again.unrun, log: again.log })
      continue
    }
    const passed = ks.filter(k => !again.has(k))
    if (passed.length > 0) undecided.push({ keys: passed, why: `${short(point)} で流し直すと通った（揺れの疑い）` })
    let still = ks.filter(k => again.has(k))
    if (i === 0 && still.length > 0) {
      const atBase = await probe(base, still)
      if (!(atBase instanceof Set)) {
        unrun.push({ keys: still, step: atBase.step, why: atBase.unrun, log: atBase.log })
        continue
      }
      const onMain = still.filter(k => atBase.has(k))
      if (onMain.length > 0) undecided.push({ keys: onMain, why: "main でも落ちる（main の側か環境）" })
      still = still.filter(k => !onMain.includes(k))
    }
    if (still.length > 0) culprits.set(point, still)
  }
  return { culprits, undecided, unrun }
}

// テストを流す worktree の point で、落ちたテストだけを流す Probe。failures は先頭で落ちた物（keyOf で引く）
// steps は流す段（テストは作り物を渡す）
export function probeIn(queue: string, logs: string, failures: Map<string, Failure>, steps: Steps = STEPS): Probe {
  return async (point, keys) => {
    const dir = join(logs, "bisect", short(point))
    mkdirSync(dir, { recursive: true })
    git(queue, "checkout", "-q", "-f", "--detach", point)
    const failed = new Set<string>()
    const installLog = join(dir, "install.log")
    if ((await runFull(steps.install, queue, installLog)).code !== 0)
      return { unrun: "bun install が落ちた", step: "install", log: installLog }
    const byStep = new Map<string, string[]>()
    for (const k of keys) {
      const f = failures.get(k)
      if (f) byStep.set(f.step, [...(byStep.get(f.step) ?? []), k])
    }
    for (const [name, ks] of byStep) {
      const s = stepOf(name, steps)
      if (!s) {
        for (const k of ks) failed.add(k)
        continue
      }
      const fs = ks.map(k => failures.get(k)).filter((f): f is Failure => f !== undefined)
      // どれも、どのファイルのどのテストか分かれば、それだけを流す
      const named = fs.every(f => f.where !== "" && f.title !== "" && f.title !== UNREAD)
      const cmds = (named ? s.step.rerunAt?.(fs, queue) : undefined) ?? [s.step.cmd]
      const env = s.step.env?.(dir) ?? {}
      for (const [i, cmd] of cmds.entries()) {
        const log = join(dir, `${name}.${i}.log`)
        const ran = await runFull(stepCmd(s.step, cmd), queue, log, env)
        if (ran.code === 0) continue
        const out = readFileSync(log, "utf8")
        const why = stoppedOf(ran, out)
        if (why !== undefined) return { unrun: why, step: name, log }
        // 段の落ち（読めない落ち）は、段が落ちれば落ち
        const unread = ks.filter(k => failures.get(k)?.title === UNREAD)
        for (const k of unread) failed.add(k)
        const tests = ks.filter(k => !unread.includes(k))
        if (tests.length === 0) continue
        const read = s.step.failures(out, dir, queue)
        // テストごとの鍵なのに、どのテストか読めなければ、落ちとせずに流しきれなかったとする（無実の頼みを落としたと決めない）
        if (read.length === 0) return { unrun: "落ちたが、落ちたテストを読めない", step: name, log }
        const seen = new Set(read.map(f => keyOf(f, s.rerunnable)))
        for (const k of tests.filter(k => seen.has(k))) failed.add(k)
        // 落ちに無いテストは通った（か、この地点に無い）とするが、テストの外の誤りで流れていないかもしれなければ、通ったとも落ちたともしない
        const whole = s.step.complete?.(out, dir, read) ?? true
        const cut = s.step.cut?.(out) ?? []
        const unsure = tests.some(k => {
          const f = failures.get(k)
          if (!f || seen.has(k) || f.where === "" || f.title === "") return false
          return !whole || cut.includes(f.where)
        })
        if (unsure)
          return { unrun: "テストの外の誤りで終わり、落ちたテストが流れたかを確かめられない", step: name, log }
      }
    }
    return failed
  }
}
