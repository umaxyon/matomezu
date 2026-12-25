// テストの段（lint・typecheck・bun test・go test・e2e）の出力から、落ちたテストを読む。merge-queue.ts の段の流し・テスター・merge-request.ts が使う
import { relative, sep } from "node:path"

// note は落ちに添える一言（e2e の落ちた時の遅れと重かった所）
export type Failure = { step: string; where: string; title: string; note?: string }
// rerun は落ちたテストを流し直した結果（流し直さなかったら none）。
// unrun は段を流しきれなかった理由（止められた・落ちたのに落ちたテストを読めない・テストの外の誤りで終わった・bun install が落ちた）。そのとき failures は空
export type StepResult = {
  step: string
  ok: boolean
  failures: Failure[]
  log: string
  rerun: "none" | "passed" | "failed"
  unrun?: string
}

// bun test の出力から落ちたテスト（where はテストのファイル）
export function bunFailures(out: string): Failure[] {
  let file = ""
  const failures: Failure[] = []
  for (const line of out.split("\n")) {
    const header = /^(\S+\.test\.tsx?):$/.exec(line)
    if (header) file = header[1] ?? ""
    const fail = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/.exec(line)
    if (fail) failures.push({ step: "unit", where: file, title: fail[1] ?? "" })
  }
  return failures
}

// go test -json の出力から落ちたテスト（where はパッケージ。title が空なのはテストの外での落ち＝ビルドの失敗など）
export function goFailures(out: string): Failure[] {
  const failures: Failure[] = []
  const failedTests = new Set<string>()
  for (const line of out.split("\n")) {
    if (!line.startsWith("{")) continue
    let e: { Action?: string; Package?: string; Test?: string }
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (e.Action !== "fail" || !e.Package) continue
    if (e.Test) {
      // サブテストは親のテストで流し直す
      const top = e.Test.split("/")[0] ?? e.Test
      const key = `${e.Package} ${top}`
      if (!failedTests.has(key)) failures.push({ step: "go", where: e.Package, title: top })
      failedTests.add(key)
    } else if (![...failedTests].some(k => k.startsWith(`${e.Package} `))) {
      failures.push({ step: "go", where: e.Package, title: "" })
    }
  }
  return failures
}

// go test -json の出力から、終わりまで流れずに落ちたパッケージ（ビルドの落ち・panic・時間切れ・途中の終了）。
// 終わりまで流れて落ちたパッケージだけが、「FAIL」だけの行を出す
export function goCut(out: string): string[] {
  const failed = new Set<string>()
  const ended = new Set<string>()
  for (const line of out.split("\n")) {
    if (!line.startsWith("{")) continue
    let e: { Action?: string; Package?: string; Test?: string; Output?: string }
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    if (!e.Package || e.Test) continue
    if (e.Action === "fail") failed.add(e.Package)
    if (e.Action === "output" && e.Output === "FAIL\n") ended.add(e.Package)
  }
  return [...failed].filter(p => !ended.has(p))
}

// bun test の集計と読み取った落ちが合い、テストの外の誤りが無いか（合わなければ流し直さない）
export function bunComplete(out: string, failures: Failure[]): boolean {
  const fail = /^\s*(\d+) fail$/m.exec(out)
  return !/^\s*\d+ errors?$/m.test(out) && Number(fail?.[1] ?? -1) === failures.length
}

type PwSpec = { title: string; file: string; line: number; tests: { status: string }[] }
type PwSuite = { title: string; specs?: PwSpec[]; suites?: PwSuite[] }

// playwright の json の報告から落ちたテスト（where は e2e のファイルと行）
export function playwrightFailures(json: string): Failure[] {
  let report: { suites?: PwSuite[]; errors?: { message?: string }[] }
  try {
    report = JSON.parse(json)
  } catch {
    return []
  }
  const failures: Failure[] = []
  const walk = (suite: PwSuite, path: string[]) => {
    for (const spec of suite.specs ?? [])
      if (spec.tests.some(t => t.status === "unexpected"))
        failures.push({ step: "e2e", where: `${spec.file}:${spec.line}`, title: [...path, spec.title].join(" > ") })
    for (const s of suite.suites ?? []) walk(s, [...path, s.title])
  }
  for (const s of report.suites ?? []) walk(s, [])
  if (failures.length === 0 && (report.errors?.length ?? 0) > 0)
    failures.push({ step: "e2e", where: "", title: report.errors?.[0]?.message?.split("\n")[0] ?? "error" })
  return failures
}

// playwright の集計と読み取った落ちが合い、テストの外の誤りが無いか（合わなければ流し直さない）
export function playwrightComplete(json: string, failures: Failure[]): boolean {
  try {
    const report = JSON.parse(json) as { stats?: { unexpected?: number }; errors?: unknown[] }
    return (report.errors?.length ?? 0) === 0 && report.stats?.unexpected === failures.length
  } catch {
    return false
  }
}

// lint と typecheck の出力から、誤りの行を少し
// biome の github の報告（--reporter=github）の誤り。見分けはファイル（root からの相対）と、規則と誤りの文（行は持たない。ほかの変更でずれる）
export function lintFailures(out: string, root: string): Failure[] {
  const found = new Map<string, Failure>()
  for (const l of out.split("\n")) {
    const m = /^::error title=([^,]*),file=([^,]*),.*?::(.*)$/.exec(l.trim())
    if (!m) continue
    const f = {
      step: "lint",
      where: relative(root, m[2] ?? "")
        .split(sep)
        .join("/"),
      title: `${m[1]} ${m[3]}`,
    }
    found.set(describe(f), f)
  }
  return [...found.values()]
}

// 型の確かめ（bun check と tsc）の誤り（file(行,列): error TSxxxx: 文 か file:行:列 - error TSxxxx: 文）。見分けはファイルと誤りの文（行は持たない）
export function typecheckFailures(out: string): Failure[] {
  const found = new Map<string, Failure>()
  for (const l of out.split("\n")) {
    const m = /^(\S.*?)(?:\(\d+,\d+\):|:\d+:\d+ -) error (TS\d+: .*)$/.exec(l.trim())
    if (!m) continue
    const f = { step: "typecheck", where: m[1] ?? "", title: m[2] ?? "" }
    found.set(describe(f), f)
  }
  return [...found.values()]
}

export const describe = (f: Failure) => `${f.step}: ${[f.where, f.title].filter(Boolean).join(" ")}`

// 落ちたテストのファイル（go はパッケージ）。e2e の where から行を外す
export const fileOf = (f: Failure) => (f.step === "e2e" ? f.where.replace(/:\d+$/, "") : f.where)

// 地点をまたいで同じテストを見分ける文。行は持たない（同じファイルの上の方にテストが足されるとずれる）。
// 題かファイル名を変えたテストは、別のテストになる
export const identify = (f: Failure) => describe({ ...f, where: fileOf(f) })
