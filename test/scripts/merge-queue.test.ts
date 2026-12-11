import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { git } from "../../scripts/git-main"
import { rebuildsFor } from "../../scripts/main-rebuild"
import { capUsable } from "../../scripts/mem-cap"
import {
  e2eStep,
  GENERATED,
  runStep,
  type Step,
  type Steps,
  stoppedNote,
  stoppedOf,
  testAll,
  UNREAD_BY_TESTS,
  unreadByTests,
  unreadFailure,
} from "../../scripts/merge-queue"
import {
  bunComplete,
  bunFailures,
  goFailures,
  lintFailures,
  playwrightFailures,
  type StepResult,
  typecheckFailures,
} from "../../scripts/step-failures"

// このファイルのテストの多くは一時のリポジトリで git を何十回も呼び、時間は git の立ち上がりで決まる（ふだん 1 本 0.2〜0.3 秒）。
// 機械全体が詰まると立ち上がりが 20 倍ほど遅れ、5 秒の既定で落ちた（M-0334）。
// 中身はこれ以上軽くできないので、このファイルだけ既定を延ばす（setDefaultTimeout はこのファイルの中だけに効く）
setDefaultTimeout(20_000)

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

test("bun test の出力から、落ちたテストとそのファイルを読む", () => {
  const out = [
    "bun test v1.4.4 (38afee6c8)",
    "",
    "test/a.test.ts:",
    "error: expect(received).toBe(expected)",
    "(fail) bad one [0.16ms]",
    "",
    "test/scripts/b.test.ts:",
    "(fail) grp > bad two [5012.00ms]",
    "",
    " 1 pass",
    " 2 fail",
  ].join("\n")
  expect(bunFailures(out)).toEqual([
    { step: "unit", where: "test/a.test.ts", title: "bad one" },
    { step: "unit", where: "test/scripts/b.test.ts", title: "grp > bad two" },
  ])
})

test("go test -json の出力から、落ちたテストを親のテストでまとめ、ビルドの失敗はテストの名前なしで読む", () => {
  const ev = (o: object) => JSON.stringify(o)
  const out = [
    ev({ Action: "run", Package: "m/internal/a", Test: "TestX" }),
    ev({ Action: "fail", Package: "m/internal/a", Test: "TestX/sub" }),
    ev({ Action: "fail", Package: "m/internal/a", Test: "TestX" }),
    ev({ Action: "fail", Package: "m/internal/a" }),
    ev({ Action: "fail", Package: "m/internal/b" }),
    "# m/internal/b",
  ].join("\n")
  expect(goFailures(out)).toEqual([
    { step: "go", where: "m/internal/a", title: "TestX" },
    { step: "go", where: "m/internal/b", title: "" },
  ])
})

test("playwright の json の報告から、落ちたテストをファイルと行で読む", () => {
  const report = {
    suites: [
      {
        title: "library.spec.ts",
        file: "library.spec.ts",
        specs: [{ title: "通る", file: "library.spec.ts", line: 10, tests: [{ status: "expected" }] }],
        suites: [
          {
            title: "書庫",
            file: "library.spec.ts",
            specs: [{ title: "並べ替え", file: "library.spec.ts", line: 220, tests: [{ status: "unexpected" }] }],
          },
        ],
      },
    ],
  }
  expect(playwrightFailures(JSON.stringify(report))).toEqual([
    { step: "e2e", where: "library.spec.ts:220", title: "書庫 > 並べ替え" },
  ])
  expect(playwrightFailures("")).toEqual([])
})

test("lint と typecheck の誤りは、ファイルと誤りの文で読み、行は持たない（同じ物は 1 つ）", () => {
  const root = "/w/tree"
  const lint = [
    "::warning title=lint/style/useConst,file=/w/tree/scripts/a.ts,line=1,endLine=1,col=1,endColumn=4::unused",
    "::error title=format,file=/w/tree/scripts/a.ts,line=3,endLine=3,col=2,endColumn=2::Formatter would have printed the following content:",
    "::error title=format,file=/w/tree/scripts/a.ts,line=9,endLine=9,col=2,endColumn=2::Formatter would have printed the following content:",
    "  × Some errors were emitted while running checks.",
  ].join("\n")
  expect(lintFailures(lint, root)).toEqual([
    { step: "lint", where: "scripts/a.ts", title: "format Formatter would have printed the following content:" },
  ])
  const tsc = [
    "web/src/x.ts(3,1): error TS2322: Type 'string' is not assignable to type 'number'.",
    "web/src/x.ts(8,5): error TS2322: Type 'string' is not assignable to type 'number'.",
    "  test/a.ts:2:7 - error TS6133: 'z' is declared but its value is never read.",
  ].join("\n")
  expect(typecheckFailures(tsc)).toEqual([
    { step: "typecheck", where: "web/src/x.ts", title: "TS2322: Type 'string' is not assignable to type 'number'." },
    { step: "typecheck", where: "test/a.ts", title: "TS6133: 'z' is declared but its value is never read." },
  ])
})

test("変わったファイルから作り直す物を決める", () => {
  const embeds = new Set(["internal/engine/engine.js"])
  const none = { install: false, web: false, go: false, plugin: false }
  expect(rebuildsFor(["docs/concept.md", "test/x.test.ts"], embeds)).toEqual(none)
  expect(rebuildsFor(["web/src/core/stage.ts"], embeds)).toEqual({ ...none, web: true })
  expect(rebuildsFor(["internal/engine/engine.js"], embeds)).toEqual({ ...none, go: true })
  expect(rebuildsFor(["internal/server/hub.go"], embeds)).toEqual({ ...none, go: true })
  expect(rebuildsFor(["bun.lock"], embeds)).toEqual({ ...none, install: true, web: true })
  expect(rebuildsFor(["clients/claude-code/hooks/x.sh"], embeds)).toEqual({ ...none, plugin: true })
  expect(rebuildsFor(["web/dist/index.html"], embeds)).toEqual(none)
})

test("bun test の集計と読み取った落ちが合わないか、テストの外の誤りがあれば、全部を読み取れていない", () => {
  const one = [{ step: "unit", where: "test/b.test.ts", title: "bad" }]
  expect(bunComplete(" 1 pass\n 1 fail\n", one)).toBe(true)
  expect(bunComplete(" 2 fail\n 1 error\n", one)).toBe(false)
  expect(bunComplete(" 2 fail\n", one)).toBe(false)
})

// 流すたびに数を 1 つ足し、決まった回までは落ちる偽のステップ
function fakeStep(
  dir: string,
  failTimes: number,
  opts: { complete?: boolean; rerun?: boolean; kept?: string[] } = {},
): Step {
  const counter = join(dir, "count")
  const script = `n=$(cat ${counter} 2>/dev/null || echo 0); n=$((n+1)); echo $n > ${counter}; [ $n -gt ${failTimes} ]`
  return {
    step: "fake",
    cmd: ["sh", "-c", script],
    failures: () => [{ step: "fake", where: "x", title: "t" }],
    complete: () => opts.complete ?? true,
    rerun: opts.rerun === false ? undefined : () => [["sh", "-c", script]],
    keep: () => opts.kept?.push(readFileSync(counter, "utf8").trim()),
  }
}

function tmp() {
  const d = mkdtempSync(join(tmpdir(), "merge-queue-step-"))
  dirs.push(d)
  return d
}

test("落ちたテストは流し直して通っても落ちとし、流し直しで通ったと返す", async () => {
  const d = tmp()
  const r = await runStep(fakeStep(d, 1), d, d)
  expect(r.ok).toBe(false)
  expect(r.rerun).toBe("passed")
  expect(r.failures).toEqual([{ step: "fake", where: "x", title: "t" }])
})

test("落ちたら、流し直す前に、はじめの回の跡を残す", async () => {
  const d = tmp()
  const kept: string[] = []
  await runStep(fakeStep(d, 1, { kept }), d, d)
  expect(kept).toEqual(["1"])
  const passed: string[] = []
  await runStep(fakeStep(tmp(), 0, { kept: passed }), d, d)
  expect(passed).toEqual([])
})

test.skipIf(!capUsable())("メモリの上限を超えたステップは、流し直さずに流しきれなかったと返す", async () => {
  const d = tmp()
  const r = await runStep({ ...fakeStep(d, 0), cmd: ["sh", "-c", "head -c 3G /dev/zero | tail -n 1"], memGB: 1 }, d, d)
  expect(r.ok).toBe(false)
  expect(r.rerun).toBe("none")
  expect(r.failures).toEqual([])
  expect(r.unrun).toBe("メモリの上限（1GB）を超えたので止められた")
})

test("シグナルで止められたステップは流しきれなかったと返し、普通に終わって読めないステップは段の落ちを返す", async () => {
  const d = tmp()
  const killed = await runStep({ ...fakeStep(d, 0), cmd: ["sh", "-c", "kill -KILL $$"] }, d, d)
  expect(killed.failures).toEqual([])
  expect(killed.unrun).toStartWith("シグナル SIGKILL")
  const unread = await runStep({ ...fakeStep(tmp(), 1), failures: () => [] }, d, d)
  expect(unread.rerun).toBe("none")
  expect(unread.unrun).toBeUndefined()
  expect(unread.failures).toEqual([unreadFailure("fake")])
})

test("止められたかは、シグナル・128 を超える終わりのコード・メモリの上限で決める", () => {
  expect(stoppedOf({ code: null, signal: "SIGTERM" }, "")).toBe("シグナル SIGTERM で止められた")
  expect(stoppedOf({ code: 137, signal: null }, "")).toBe("シグナル 9 で止められた")
  expect(stoppedOf({ code: 137, signal: null }, "mem-cap: peak=1MB oom_kill=1 max=4GB")).toBe(
    "メモリの上限（4GB）を超えたので止められた",
  )
  expect(stoppedOf({ code: 1, signal: null }, "")).toBeUndefined()
})

test("流し直してもまた落ちれば、流し直しても落ちたと返す", async () => {
  const d = tmp()
  const r = await runStep(fakeStep(d, 2), d, d)
  expect(r.ok).toBe(false)
  expect(r.rerun).toBe("failed")
})

test("流し直す手が無いか、落ちを全部は読み取れていなければ流し直さない", async () => {
  for (const opts of [{ rerun: false }, { complete: false }]) {
    const d = tmp()
    const r = await runStep(fakeStep(d, 1, opts), d, d)
    expect(r.ok).toBe(false)
  }
})

test("テストの結果を変えない差分は、表のファイルの中身の直し（M）だけ", () => {
  const ignored = [
    "M\t.claude/shiteki-kaizen.md",
    "M\t.claude/agents/refactor-review.md",
    "M\tdocs/concept.md",
    "M\tconventions/workflow.md",
    "M\tAGENT.md",
  ]
  expect(unreadByTests(ignored.join("\n"))).toBe(true)
  expect(unreadByTests("")).toBe(true)
  for (const row of [
    "A\tdocs/new.md",
    "D\tconventions/workflow.md",
    "R100\tconventions/a.md\tconventions/b.md",
    "M\tclients/claude-code/skills/join/SKILL.md",
    "M\tconventions/sub/x.md",
    "M\tdocs/a.txt",
    "M\tweb/README.md",
  ])
    expect(unreadByTests(`M\tdocs/concept.md\n${row}`)).toBe(false)
})

// テストが流すコード（テスト・スクリプト・web・Go・clients）が、表のファイルを読み始めていないか。表のファイルの名前の出る所と、
// リポジトリの根から表のフォルダへのパスを組む所を集め、分かっている物（読まずに名前を使うだけの物）と比べる
test("表のファイルを、テストが流すコードが読まない", () => {
  const root = join(import.meta.dir, "../..")
  const tracked = git(root, "ls-files").split("\n")
  const listed = tracked.filter(f => UNREAD_BY_TESTS.some(p => p.test(f)))
  const names = [...new Set(listed.map(f => f.slice(f.lastIndexOf("/") + 1)))]
  const code = tracked.filter(
    f =>
      /\.(ts|tsx|js|mjs|go)$/.test(f) &&
      !f.startsWith("_old_docs/") &&
      f !== GENERATED.path &&
      // 表と口そのもののテストは、表のファイルの名前で差分を組む
      f !== "test/scripts/merge-queue.test.ts" &&
      f !== "test/scripts/merge-request.test.ts",
  )
  // docs はフォルダの id の "docs" とぶつかるので、名前の照合だけで見る
  const folderPath = /["'`](\.claude|conventions)["'`/]/
  const found = new Set<string>()
  for (const f of code) {
    const text = readFileSync(join(root, f), "utf8")
    for (const n of names) if (text.includes(n)) found.add(`${f} ${n}`)
    if (folderPath.test(text)) found.add(`${f} folder`)
  }
  expect([...found].sort()).toEqual(
    [
      // README.md はディレクトリ図のテストの中の名前
      "e2e/dir.spec.ts README.md",
      "test/plugins/page-types/dir/dir-edit.test.ts README.md",
      "test/plugins/page-types/dir/dir-screen.test.tsx README.md",
      // README.md はディレクトリ構成図の作例の中の名前
      "web/src/plugins/page-types/dir/examples.ts README.md",
      // glossary.md は用語集をエクスポートするファイルの名前
      "web/src/plugins/page-types/project-glossary/messages.ts glossary.md",
      // 会話の記録の文字の形
      "test/scripts/relay-log-claude.test.ts CLAUDE.md",
      // 規約の md の名前を、コメントで指すだけ
      "test/rules/architecture.test.ts architecture.md",
      "test/rules/definitions.test.ts definitions.md",
      // conventions/<名前>.md が在るかだけを見る
      "test/rules/workflow.test.ts folder",
      // ホームかプロジェクトの .claude の settings や会話の記録（md でない）
      "clients/claude-code/program/context.go folder",
      "clients/claude-code/program/context_test.go folder",
      "scripts/ask-log.ts folder",
      "scripts/main-rebuild.ts folder",
      "scripts/restart-subs.ts folder",
      // 入れた物の差分のパスを、事例のファイルの名前と比べるだけ（頭のコメントは AGENT.md の節を指す）
      "scripts/integration.ts AGENT.md",
      "scripts/integration.ts folder",
      "scripts/integration.ts shiteki-kaizen.md",
      // 用語集の md の書き出しと、その名前との照合（中身は読まない）
      "scripts/integration.ts glossary.md",
      "scripts/glossary-export.ts glossary.md",
      // テストの中で作るリポジトリのフォルダ
      "test/scripts/glossary-export.test.ts folder",
    ].sort(),
  )
})

// testAll の作り物の段: cmd を sh で流し、名前を ran に書く
function fakeSteps(go: string, e2e: string): Steps {
  const step = (name: string, script: string): Step => ({
    step: name,
    cmd: ["sh", "-c", `echo ${name} >> ran; ${script}`],
    failures: () => [{ step: name, where: "", title: "" }],
  })
  return {
    install: ["sh", "-c", "true"],
    light: [step("unit", "true")],
    go: step("go", go),
    e2e: step("e2e", e2e),
  }
}
const ranIn = (d: string) => readFileSync(join(d, "ran"), "utf8").split("\n").filter(Boolean).sort()
const stepsOf = (rs: StepResult[]) => rs.map(r => `${r.step}:${r.ok}`)

test("軽い段が通れば、go と e2e を同時に流して両方を返す。軽い段が落ちれば go だけ", async () => {
  const d = tmp()
  const both = await testAll(d, join(d, "logs"), fakeSteps("true", "true"))
  expect(stepsOf(both)).toEqual(["unit:true", "go:true", "e2e:true"])
  const d2 = tmp()
  const steps = fakeSteps("true", "true")
  const goOnly = await testAll(d2, join(d2, "logs"), {
    ...steps,
    light: [{ step: "unit", cmd: ["sh", "-c", "echo unit >> ran; exit 1"], failures: () => [] }],
  })
  expect(stepsOf(goOnly)).toEqual(["unit:false", "go:true"])
  expect(ranIn(d2)).toEqual(["go", "unit"])
})

// 止めるのはプロセスのグループごと（テスターは Linux で動く）
test.skipIf(process.platform === "win32")("go が落ちたら e2e を止め、e2e の結果は返さない", async () => {
  const d = tmp()
  const started = Date.now()
  const steps = fakeSteps("sleep 1; exit 1", "sleep 30; touch finished")
  const rs = await testAll(d, join(d, "logs"), steps)
  expect(stepsOf(rs)).toEqual(["unit:true", "go:false"])
  expect(Date.now() - started).toBeLessThan(20_000)
  expect(existsSync(join(d, "finished"))).toBe(false)
})

test("e2e の落ちに、はじめの回で止まった所を添える。表に無い落ちには何も添えない", () => {
  const stopped = { "shape-panel.spec.ts:15": "Click @ e2e/helpers/stage-menu.ts:50" }
  expect(stoppedNote("shape-panel.spec.ts:15", stopped)).toBe("（止まった所 Click @ e2e/helpers/stage-menu.ts:50）")
  expect(stoppedNote("smoke.spec.ts:300", stopped)).toBe("")
})

test("テスターの e2e は --reporter を付けず、playwright.config.ts のレポーター（止まった所を書く物）で流す", () => {
  expect(e2eStep.cmd.some(a => a.startsWith("--reporter"))).toBe(false)
})
