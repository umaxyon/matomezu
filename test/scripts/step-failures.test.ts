import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { unitCmd } from "../../scripts/merge-queue"
import {
  bunComplete,
  bunFailures,
  goCut,
  goFailures,
  identify,
  lintFailures,
  playwrightFailures,
  typecheckFailures,
} from "../../scripts/step-failures"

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

test("いくつものプロセスで流した単体のテストの出力から、落ちたテストを、そのファイルと一緒に全部読む", () => {
  const dir = mkdtempSync(join(tmpdir(), "unit-parallel-"))
  try {
    const names = ["a", "b", "c", "d"].map(n => `${n}.test.ts`)
    for (const n of names)
      writeFileSync(
        join(dir, n),
        `import { expect, test } from "bun:test"
test("ok ${n}", () => {})
test("bad ${n}", async () => { await Bun.sleep(50); expect(1).toBe(2) })
`,
      )
    const [bin = "", ...args] = unitCmd(names, 2)
    const ran = Bun.spawnSync([bin, ...args], { cwd: dir, stdout: "pipe", stderr: "pipe" })
    const out = ran.stdout.toString() + ran.stderr.toString()
    const failures = bunFailures(out)
    expect(failures.map(f => [f.where, f.title]).sort()).toEqual(names.map(n => [n, `bad ${n}`]))
    expect(bunComplete(out, failures)).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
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

test("go の、終わりまで流れずに落ちたパッケージ（panic・ビルドの落ち）だけを読む", () => {
  const ev = (e: object) => JSON.stringify(e)
  const out = [
    ev({ Action: "fail", Package: "m/ended", Test: "TestA" }),
    ev({ Action: "output", Package: "m/ended", Output: "FAIL\n" }),
    ev({ Action: "output", Package: "m/ended", Output: "FAIL\tm/ended\t0.004s\n" }),
    ev({ Action: "fail", Package: "m/ended" }),
    ev({ Action: "fail", Package: "m/panics", Test: "TestA" }),
    ev({ Action: "output", Package: "m/panics", Output: "FAIL\tm/panics\t0.005s\n" }),
    ev({ Action: "fail", Package: "m/panics" }),
    ev({ Action: "output", Package: "m/broken", Output: "FAIL\tm/broken [build failed]\n" }),
    ev({ Action: "fail", Package: "m/broken" }),
  ].join("\n")
  expect(goCut(out)).toEqual(["m/panics", "m/broken"])
})

test("落ちたテストの見分けは、e2e の行を持たず、describe の違う同じ題を分ける", () => {
  const at = (line: number, title: string) => identify({ step: "e2e", where: `a.spec.ts:${line}`, title })
  expect(at(322, "書庫 > 並べ替え")).toBe(at(341, "書庫 > 並べ替え"))
  expect(at(322, "書庫 > 並べ替え")).not.toBe(at(322, "棚 > 並べ替え"))
  expect(identify({ step: "go", where: "m/a", title: "TestX" })).toBe("go: m/a TestX")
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

test("bun test の集計と読み取った落ちが合わないか、テストの外の誤りがあれば、全部を読み取れていない", () => {
  const one = [{ step: "unit", where: "test/b.test.ts", title: "bad" }]
  expect(bunComplete(" 1 pass\n 1 fail\n", one)).toBe(true)
  expect(bunComplete(" 2 fail\n 1 error\n", one)).toBe(false)
  expect(bunComplete(" 2 fail\n", one)).toBe(false)
})

// 流すたびに数を 1 つ足し、決まった回までは落ちる偽のステップ
