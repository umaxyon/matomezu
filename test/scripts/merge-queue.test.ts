import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { git } from "../../scripts/git-main"
import { MEM_CAP_MARK } from "../../scripts/mem-cap"
import {
  e2eStep,
  GENERATED,
  goTestCmd,
  runStep,
  STEPS,
  type Step,
  type Steps,
  stoppedNote,
  stoppedOf,
  testAll,
  UNREAD_BY_TESTS,
  unitCmd,
  unreadByTests,
  unreadFailure,
} from "../../scripts/merge-queue"
import type { StepResult } from "../../scripts/step-failures"

// 一時リポジトリで git を繰り返し起動するテストに、このファイルの制限時間を合わせる
setDefaultTimeout(30_000)

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

function fakeStep(
  dir: string,
  failTimes: number,
  opts: { complete?: boolean; rerun?: boolean; kept?: string[] } = {},
): Step {
  const counter = join(dir, "count")
  // パスは ' で囲む（Windows のパスの \ を sh に食わせない）
  const script = `n=$(cat '${counter}' 2>/dev/null || echo 0); n=$((n+1)); echo $n > '${counter}'; [ $n -gt ${failTimes} ]`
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

// 本物の上限は mem-cap.test.ts が確かめる。ここは mem-cap.ts の記録の行を真似て返す
test("メモリの上限を超えたステップは、流し直さずに流しきれなかったと返す", async () => {
  const d = tmp()
  const mark = `echo "${MEM_CAP_MARK} peak=1024MB oom_kill=1 oom=1 max=1GB" >&2; exit 137`
  const r = await runStep({ ...fakeStep(d, 0), cmd: ["sh", "-c", mark] }, d, d)
  expect(r.ok).toBe(false)
  expect(r.rerun).toBe("none")
  expect(r.failures).toEqual([])
  expect(r.unrun).toBe("メモリの上限（1GB）を超えたので止められた")
})

test("シグナルで止められたステップは流しきれなかったと返し、普通に終わって読めないステップは段の落ちを返す", async () => {
  const d = tmp()
  // Windows の sh の kill -KILL $$ は、シグナルで止まったと返らない
  if (process.platform !== "win32") {
    const killed = await runStep({ ...fakeStep(d, 0), cmd: ["sh", "-c", "kill -KILL $$"] }, d, d)
    expect(killed.failures).toEqual([])
    expect(killed.unrun).toStartWith("シグナル SIGKILL")
  }
  const unread = await runStep({ ...fakeStep(tmp(), 1), failures: () => [] }, d, d)
  expect(unread.rerun).toBe("none")
  expect(unread.unrun).toBeUndefined()
  expect(unread.failures).toEqual([unreadFailure("fake")])
})

test("止められたかは、シグナル・128 を超える終わりのコード・メモリの上限で決める", () => {
  expect(stoppedOf({ code: null, signal: "SIGTERM" }, "")).toBe("シグナル SIGTERM で止められた")
  expect(stoppedOf({ code: 137, signal: null }, "")).toBe("シグナル 9 で止められた")
  expect(stoppedOf({ code: 137, signal: null }, "mem-cap: peak=1MB oom_kill=1 oom=1 max=4GB")).toBe(
    "メモリの上限（4GB）を超えたので止められた",
  )
  // 段の上限に達していないのに止められたのは、上の枠が埋まったとき
  expect(stoppedOf({ code: 137, signal: null }, "mem-cap: peak=1MB oom_kill=2 oom=0 max=4GB")).toBe(
    "上の枠のメモリが埋まったので止められた（段の上限 4GB には達していない）",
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
      // Grok Build のアプリに入れるプラグインのスキル
      "clients/grok/desktop/install_test.go SKILL.md",
      // OpenCode のスキルの仮想パスと、clients の各プラグインのスキルを比べるテスト
      "clients/opencode/matomezu.ts SKILL.md",
      "test/clients/opencode/matomezu.test.ts SKILL.md",
      // README.md はディレクトリ図のテストの中の名前
      "e2e/dir.spec.ts README.md",
      "test/plugins/page-types/dir/dir-edit.test.ts README.md",
      "test/plugins/page-types/dir/dir-screen.test.tsx README.md",
      // npm に出す README.md を、パッケージを作るときとリリースの前に作る（テストは作り物の文で流す）
      "scripts/npm-pack.ts README.md",
      "scripts/npm-pack/readme.ts README.md",
      // README.md はディレクトリ構成図の作例の中の名前
      "web/src/plugins/page-types/dir/examples.ts README.md",
      // glossary.md は用語集をエクスポートするファイルの名前
      "web/src/plugins/project-glossary/messages.ts glossary.md",
      // 作り直す物を決める差分の、例のパス
      "test/scripts/main-rebuild.test.ts concept.md",
      // 会話の記録の文字の形
      "test/scripts/relay-log-claude.test.ts CLAUDE.md",
      // 開発者プロジェクトの雛形が書くファイルの名前
      "internal/plugin/scaffold_test.go CLAUDE.md",
      // OpenCode が個人の指示をモデルに送る事の案内の文に出る、ファイルの名前
      "clients/opencode/program/program.go CLAUDE.md",
      "web/src/plugins/base/participant/AiJoinGuideDialog.tsx CLAUDE.md",
      "web/src/plugins/base/participant/messages.ts CLAUDE.md",
      "test/plugins/base/ai-join-guide.test.tsx CLAUDE.md",
      "web/src/plugins/language-de/base.ts CLAUDE.md",
      "web/src/plugins/language-es/base.ts CLAUDE.md",
      "web/src/plugins/language-fr/base.ts CLAUDE.md",
      "web/src/plugins/language-it/base.ts CLAUDE.md",
      "web/src/plugins/language-ko/base.ts CLAUDE.md",
      "web/src/plugins/language-pt-br/base.ts CLAUDE.md",
      "web/src/plugins/language-vi/base.ts CLAUDE.md",
      "web/src/plugins/language-zh-cn/base.ts CLAUDE.md",
      "web/src/plugins/language-zh-tw/base.ts CLAUDE.md",
      // 開発者プロジェクトをまとめた zip に入れるファイルの名前
      "internal/plugin/pack_test.go README.md",
      // 追従を比べる道具が、試し場のリポジトリに書くファイルの名前
      "eval/follow/scenarios/format-duration.ts CLAUDE.md",
      "eval/follow/scenarios/missing-deps.ts CLAUDE.md",
      "eval/follow/scenarios/status-page.ts CLAUDE.md",
      "eval/follow/bare/plays.ts README.md",
      // 利用者の指示のファイルが試し場に混ざらないかを見る（コメントと、作り物の会話の記録のパス）
      "eval/follow/bare/lab.ts CLAUDE.md",
      "test/eval/bare.test.ts CLAUDE.md",
      // 使い方の置き場を、コメントで指すだけ
      "eval/follow/bare/run.ts README.md",
      // 使い方と結果の置き場と、試しで読ませない指示のファイルを、コメントで指すだけ
      "eval/environments/programs/claude.ts CLAUDE.md",
      // 試しのホームに作る .claude（リポジトリの物は読まない）
      "eval/environments/programs/claude.ts folder",
      "eval/environments/programs/opencode.ts CLAUDE.md",
      "eval/environments/run.ts README.md",
      "eval/environments/tool/steps.ts README.md",
      "eval/environments/tool/steps.ts manual-checks.md",
      // 試し場の AI のプログラムの設定と会話の記録（md でない）
      "eval/follow/tool/programs.ts folder",
      "eval/follow/bare/lab.ts folder",
      // 一時のリポジトリに書く、md だけの頼みのファイルの名前
      "test/scripts/tester.test.ts folder",
      "test/scripts/tester.test.ts shiteki-kaizen.md",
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
      "scripts/sessions.ts folder",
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

// 1 回目だけ落ち、流し直すと通る段
const flakyOnce = (name: string): Step => {
  const script = `echo ${name} >> ran; [ -e ${name}.again ] || { touch ${name}.again; exit 1; }`
  return {
    step: name,
    cmd: ["sh", "-c", script],
    failures: () => [{ step: name, where: "x", title: "t" }],
    rerun: () => [["sh", "-c", script]],
  }
}

test("軽い段が揺れても（流し直して通れば）、go と e2e を流す", async () => {
  const d = tmp()
  const rs = await testAll(d, join(d, "logs"), { ...fakeSteps("true", "true"), light: [flakyOnce("unit")] })
  expect(stepsOf(rs)).toEqual(["unit:false", "go:true", "e2e:true"])
  expect(rs[0]?.rerun).toBe("passed")
  expect(ranIn(d)).toEqual(["e2e", "go", "unit", "unit"])
})

test("go が揺れても（流し直して通れば）、e2e を止めずに結果を返す", async () => {
  const d = tmp()
  const steps = { ...fakeSteps("true", "sleep 2; touch finished"), go: flakyOnce("go") }
  const rs = await testAll(d, join(d, "logs"), steps)
  expect(stepsOf(rs)).toEqual(["unit:true", "go:false", "e2e:true"])
  expect(existsSync(join(d, "finished"))).toBe(true)
})

test("e2e の落ちに、はじめの回で止まった所を添える。表に無い落ちには何も添えない", () => {
  const stopped = { "shape-panel.spec.ts:15": "Click @ e2e/helpers/stage-menu.ts:50" }
  expect(stoppedNote("shape-panel.spec.ts:15", stopped)).toBe("（止まった所 Click @ e2e/helpers/stage-menu.ts:50）")
  expect(stoppedNote("smoke.spec.ts:300", stopped)).toBe("")
})

test("テスターの e2e は --reporter を付けず、playwright.config.ts のレポーター（止まった所を書く物）で流す", () => {
  expect(e2eStep.cmd.some(a => a.startsWith("--reporter"))).toBe(false)
})

test("テスターは storage を PostgreSQL のデータベースでも流し、落ちは go-postgres の段の物として流し直す。Docker が無ければ流しきれなかった段とする", () => {
  const pg = STEPS.light.find(s => s.step === "go-postgres")
  expect(pg?.env?.("").MATOMEZU_TEST_STORE).toBe("postgres")
  const out = JSON.stringify({ Action: "fail", Package: "example/storage", Test: "TestX" })
  const fs = pg?.failures(out, "", "") ?? []
  expect(fs.map(f => f.step)).toEqual(["go-postgres"])
  expect(pg?.rerun?.(fs)?.[0]).toContain("^(TestX)$")
  expect(pg?.missing?.("Docker is not running: start Docker Desktop")).toContain("Docker Desktop")
  expect(pg?.missing?.(out)).toBeUndefined()
})

test("途中で終わった（panic・時間切れ）Go のパッケージは、残りのテストが流れていないので、落ちたテストだけでなく全部を流し直す", async () => {
  const line = (e: object) => JSON.stringify(e)
  const out = [
    line({ Action: "fail", Package: "m/cut", Test: "TestX" }),
    line({ Action: "fail", Package: "m/cut" }),
    line({ Action: "fail", Package: "m/ended", Test: "TestY" }),
    line({ Action: "output", Package: "m/ended", Output: "FAIL\n" }),
    line({ Action: "fail", Package: "m/ended" }),
  ].join("\n")
  const d = tmp()
  writeFileSync(join(d, "out"), out)
  for (const step of [STEPS.go, STEPS.light.find(s => s.step === "go-postgres")]) {
    if (!step) throw new Error("段が無い")
    const reruns: string[][] = []
    const r = await runStep(
      {
        ...step,
        cmd: ["sh", "-c", "cat out; exit 1"],
        memGB: undefined,
        rerun: (fs, cut) => {
          reruns.push(...(step.rerun?.(fs, cut) ?? []))
          return [["sh", "-c", "true"]]
        },
      },
      d,
      d,
    )
    expect(r.rerun).toBe("passed")
    expect(reruns).toEqual([goTestCmd(["m/cut"]), [...goTestCmd(["m/ended"]), "-run", "^(TestY)$"]])
  }
})

test("Go は差分・全体・PostgreSQL と流し直しで 1 パッケージの上限を 20 分にする", () => {
  const cmd = ["go", "test", "-json", "-timeout=20m"]
  expect(goTestCmd(["./a", "./b"])).toEqual([...cmd, "./a", "./b"])
  const pg = STEPS.light.find(s => s.step === "go-postgres")
  expect(pg?.cmd).toEqual([...cmd, "./internal/storage"])
  expect(STEPS.go.cmd).toEqual([...cmd, "./..."])
  for (const step of [STEPS.go, pg]) {
    const again = step?.rerun?.([{ step: step.step, where: "example/storage", title: "TestX" }])
    expect(again).toEqual([[...cmd, "example/storage", "-run", "^(TestX)$"]])
  }
})

test("別の地点で確かめるコマンドは、その地点に無いファイルとパッケージを外し、e2e は行を付けない", () => {
  const d = tmp()
  mkdirSync(join(d, "e2e"))
  mkdirSync(join(d, "test"))
  mkdirSync(join(d, "internal/a"), { recursive: true })
  mkdirSync(join(d, "internal/empty"))
  writeFileSync(join(d, "go.mod"), "module example.com/m\n\ngo 1.27\n")
  for (const f of ["e2e/a.spec.ts", "test/a.test.ts", "internal/a/a.go"]) writeFileSync(join(d, f), "")
  const f = (step: string, where: string, title = "TestX") => ({ step, where, title })
  const e2e = [f("e2e", "a.spec.ts:3", "x"), f("e2e", "a.spec.ts:9", "y"), f("e2e", "gone.spec.ts:1", "z")]
  expect(e2eStep.rerunAt?.(e2e, d)).toEqual([[...e2eStep.cmd, "e2e/a.spec.ts"]])
  expect(e2eStep.rerunAt?.(e2e.slice(2), d)).toEqual([])
  const unit = STEPS.light.find(s => s.step === "unit")
  const again = unit?.rerunAt?.([f("unit", "test/a.test.ts"), f("unit", "test/gone.test.ts")], d)
  expect(again?.map(c => c.slice(-1))).toEqual([["./test/a.test.ts"]])
  expect(again?.[0]).not.toContain("./test/gone.test.ts")
  expect(unit?.rerunAt?.([f("unit", "test/gone.test.ts")], d)).toEqual([])
  for (const step of [STEPS.go, STEPS.light.find(s => s.step === "go-postgres")]) {
    const pkgs = ["a", "gone", "empty"].map(p => f(step?.step ?? "", `example.com/m/internal/${p}`))
    expect(step?.rerunAt?.(pkgs, d)).toEqual([[...goTestCmd(["example.com/m/internal/a"]), "-run", "^(TestX)$"]])
  }
})

test("単体のテストは、まとめて流すときも落ちたテストを流し直すときも、同じ 1 件の上限を付ける", () => {
  const limit = (cmd: string[]) => cmd.filter(a => a.startsWith("--timeout="))
  const unit = STEPS.light.find(s => s.step === "unit")
  const again = unit?.rerun?.([{ step: "unit", where: "test/a.test.ts", title: "t" }]) ?? []
  const limits = limit(unitCmd(["test"], 2))
  expect(limits).toHaveLength(1)
  expect(again.map(limit)).toEqual([limits])
  expect(limit(unit?.cmd ?? [])).toEqual(limits)
})

test("全部のテストの単体の段は、AI のプログラムの中で流しても、通ったテストの時間を unit.log に残す", async () => {
  const unit = STEPS.light.find(s => s.step === "unit")
  if (!unit) throw new Error("unit の段が無い")
  const d = tmp()
  writeFileSync(join(d, "a.test.ts"), 'import { test } from "bun:test"\ntest("small", () => Bun.sleep(5))\n')
  // PATH の bun は、版の指定が無い一時フォルダでは起動しないことがある（asdf など）ので、今の bun を使う
  const cmd = [process.execPath, ...unitCmd(["a.test.ts"], 2).slice(1)]
  const marks = ["CLAUDECODE", "AGENT", "REPL_ID"]
  const before = marks.map(m => [m, process.env[m]] as const)
  for (const m of marks) process.env[m] = "1"
  try {
    const r = await runStep({ ...unit, cmd, memGB: undefined }, d, d)
    expect(r.ok).toBe(true)
  } finally {
    for (const [m, v] of before) {
      if (v === undefined) delete process.env[m]
      else process.env[m] = v
    }
  }
  expect(readFileSync(join(d, "unit.log"), "utf8")).toMatch(/^\(pass\) small \[[\d.]+ms\]$/m)
})
