import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { capUsable } from "../../scripts/mem-cap"
import {
  beyondNormal,
  bunComplete,
  bunFailures,
  e2eStep,
  type Failure,
  FULL_RUN,
  FULL_RUN_EVERY_MS,
  fastForward,
  fullRunDue,
  GENERATED,
  git,
  goFailures,
  lintFailures,
  NET_SCREEN,
  type NetTests,
  type NetTouch,
  netTouchOf,
  playwrightFailures,
  pushMain,
  rebuildsFor,
  runStep,
  type Step,
  type StepResult,
  type Steps,
  stepsFor,
  stoppedNote,
  testAll,
  typecheckFailures,
  UNREAD_BY_TESTS,
  unreadByTests,
  withMainLock,
} from "../../scripts/merge-queue"

// このファイルのテストの多くは一時のリポジトリで git を何十回も呼び、時間は git の立ち上がりで決まる（ふだん 1 本 0.2〜0.3 秒）。
// 機械全体が詰まると立ち上がりが 20 倍ほど遅れ、5 秒の既定で落ちた（M-0334）。
// 中身はこれ以上軽くできないので、このファイルだけ既定を延ばす（setDefaultTimeout はこのファイルの中だけに効く）
setDefaultTimeout(20_000)

// main を進めるロックは flock で取る。flock の無い所ではロックを使うテストを飛ばす
const noFlock = !Bun.which("flock")

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

// main と、main を checkout した worktree と、取り込み専用の worktree を持つ一時のリポジトリ
function repo() {
  const root = mkdtempSync(join(tmpdir(), "merge-queue-"))
  dirs.push(root)
  const main = join(root, "main")
  const queue = join(root, "queue")
  execFileSync("git", ["init", "-q", "-b", "main", main])
  for (const [k, v] of [
    ["user.name", "t"],
    ["user.email", "t@example.com"],
  ] as const)
    git(main, "config", k, v)
  const commit = (file: string, text: string, message: string) => {
    mkdirSync(dirname(join(main, file)), { recursive: true })
    writeFileSync(join(main, file), text)
    git(main, "add", file)
    git(main, "commit", "-q", "-m", message)
    return git(main, "rev-parse", "HEAD")
  }
  commit("a.txt", "a\n", "a")
  const branch = (name: string, file: string, text: string) => {
    git(main, "checkout", "-q", "-b", name, "main")
    const sha = commit(file, text, name)
    git(main, "checkout", "-q", "main")
    return { name, sha }
  }
  git(main, "worktree", "add", "-q", "--detach", queue, "HEAD")
  return { main, queue, commit, branch }
}

test("main が base から進んでいれば ff せず moved、追跡するファイルに未コミットがあれば dirty", () => {
  const r = repo()
  const base = git(r.main, "rev-parse", "HEAD")
  const tip = r.branch("b1", "b1.txt", "1\n").sha
  r.commit("m.txt", "m\n", "main moves")
  expect(fastForward(r.main, base, tip)).toBe("moved")

  const now = git(r.main, "rev-parse", "HEAD")
  git(r.main, "checkout", "-q", "-b", "b2", tip)
  git(r.main, "merge", "-q", "--no-edit", now)
  const again = git(r.main, "rev-parse", "HEAD")
  git(r.main, "checkout", "-q", "main")
  writeFileSync(join(r.main, "a.txt"), "edited\n")
  expect(fastForward(r.main, now, again)).toBe("dirty")
  git(r.main, "checkout", "-q", "--", "a.txt")
  expect(fastForward(r.main, now, again)).toBe("done")
  expect(git(r.main, "rev-parse", "HEAD")).toBe(again)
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
  expect(playwrightFailures("")).toEqual([{ step: "e2e", where: "", title: "no report" }])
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

test.skipIf(!capUsable())("メモリの上限を超えたステップは、流し直さずに上限で止めたと返す", async () => {
  const d = tmp()
  const r = await runStep({ ...fakeStep(d, 0), cmd: ["sh", "-c", "head -c 3G /dev/zero | tail -n 1"], memGB: 1 }, d, d)
  expect(r.ok).toBe(false)
  expect(r.rerun).toBe("none")
  expect(r.failures).toEqual([{ step: "fake", where: "", title: "メモリの上限（1GB）を超えたので止めた" }])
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

test("main を origin へ push し、origin の main が進む", () => {
  const { main, commit } = repo()
  const origin = join(dirname(main), "origin.git")
  execFileSync("git", ["init", "-q", "--bare", origin])
  git(main, "remote", "add", "origin", origin)
  const sha = commit("b.txt", "b\n", "b")
  expect(pushMain(main)).toEqual({ ok: true })
  expect(git(origin, "rev-parse", "refs/heads/main")).toBe(sha)
})

test("push できなければ理由の 1 行を返す", () => {
  const { main } = repo()
  git(main, "remote", "add", "origin", join(dirname(main), "missing.git"))
  const r = pushMain(main)
  expect(r.ok).toBe(false)
  if (!r.ok) expect(r.why).not.toBe("")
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
      "scripts/merge-queue.ts folder",
      "scripts/restart-subs.ts folder",
      // 入れた物の差分のパスを、事例のファイルの名前と比べるだけ（頭のコメントは AGENT.md の節を指す）
      "scripts/integration.ts AGENT.md",
      "scripts/integration.ts folder",
      "scripts/integration.ts shiteki-kaizen.md",
    ].sort(),
  )
})

test("e2e は、どれも中身の直しで、テストの読まない md か e2e の読まない scripts/・test/ の物なら流さない", () => {
  const reads = new Set(["scripts/e2e-build.ts", "test/lineup.ts"])
  const none: NetTouch = () => false
  const e2e = (diff: string) => stepsFor(diff, reads, none).e2e
  expect(e2e("")).toBe(false)
  expect(e2e("M\tscripts/merge-queue.ts\nM\ttest/scripts/merge-queue.test.ts\nM\tdocs/a.md")).toBe(false)
  expect(e2e("M\tscripts/e2e-build.ts")).toBe(true)
  expect(e2e("M\ttest/lineup.ts")).toBe(true)
  expect(e2e("M\tweb/src/ui/a.ts")).toBe(true)
  expect(e2e("M\tinternal/server/a.go")).toBe(true)
  expect(e2e("M\te2e/a.spec.ts")).toBe(true)
  expect(e2e("A\tscripts/new.ts")).toBe(true)
  expect(e2e("R100\tscripts/a.ts\tscripts/b.ts")).toBe(true)
})

test("ホストをまたぐテストは、印の付いたテストか、その Go のテストのパッケージと import するパッケージのソースか、@net が確かめる画面が変わったら流す", () => {
  const d = tmp()
  const put = (rel: string, text: string) => {
    mkdirSync(dirname(join(d, rel)), { recursive: true })
    writeFileSync(join(d, rel), text)
  }
  put("go.mod", "module example.com/m\n\ngo 1.27\n")
  put(
    "internal/server/peer_test.go",
    'import (\n\t"testing"\n\t"example.com/m/internal/peer"\n)\n\nfunc TestX(t *testing.T) {\n\tt.Parallel()\n\tcrossesHosts(t)\n}\n',
  )
  put("internal/server/book_test.go", "func TestY(t *testing.T) {\n\tt.Parallel()\n}\n")
  put("internal/storage/storage_test.go", "func TestZ(t *testing.T) {\n\tt.Parallel()\n}\n")
  put("e2e/pairing.spec.ts", 'test("a", { tag: "@net" }, async () => {})\n')
  put("e2e/book.spec.ts", 'test("b", async () => {})\n')
  const touch = netTouchOf(d)
  const net = (diff: string) => stepsFor(diff, new Set(), touch).net
  expect(net("M\tinternal/server/peer_test.go")).toBe(true)
  expect(net("M\tinternal/server/book.go")).toBe(true)
  expect(net("D\tinternal/peer/mdns.go")).toBe(true)
  expect(net("M\te2e/pairing.spec.ts")).toBe(true)
  expect(net(`M\t${NET_SCREEN}index.ts`)).toBe(true)
  expect(net("R100\tinternal/storage/old.go\tinternal/server/peer.go")).toBe(true)
  expect(
    net(
      "M\tinternal/server/book_test.go\nM\tinternal/storage/storage.go\nM\tinternal/engine/engine.js\nM\te2e/book.spec.ts\nM\tweb/src/plugins/base/index.ts",
    ),
  ).toBe(false)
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
    go: () => step("go", go),
    e2e: () => step("e2e", e2e),
  }
}
const ranIn = (d: string) => readFileSync(join(d, "ran"), "utf8").split("\n").filter(Boolean).sort()
const stepsOf = (rs: StepResult[]) => rs.map(r => `${r.step}:${r.ok}`)
const plain = { net: false, full: false }

test("go が通れば、go と e2e を同時に流して両方を返す。e2e を流さない回は go だけ", async () => {
  const d = tmp()
  const both = await testAll(d, join(d, "logs"), { e2e: true, ...plain }, fakeSteps("true", "true"))
  expect(stepsOf(both)).toEqual(["unit:true", "go:true", "e2e:true"])
  const d2 = tmp()
  const goOnly = await testAll(d2, join(d2, "logs"), { e2e: false, ...plain }, fakeSteps("true", "true"))
  expect(stepsOf(goOnly)).toEqual(["unit:true", "go:true"])
  expect(ranIn(d2)).toEqual(["go", "unit"])
})

// 止めるのはプロセスのグループごと（テスターは Linux で動く）
test.skipIf(process.platform === "win32")("go が落ちたら e2e を止め、e2e の結果は返さない", async () => {
  const d = tmp()
  const started = Date.now()
  const steps = fakeSteps("sleep 1; exit 1", "sleep 30; touch finished")
  const rs = await testAll(d, join(d, "logs"), { e2e: true, ...plain }, steps)
  expect(stepsOf(rs)).toEqual(["unit:true", "go:false"])
  expect(Date.now() - started).toBeLessThan(20_000)
  expect(existsSync(join(d, "finished"))).toBe(false)
})

test("全部を流すのは、全部を流して通った記録が無いか、そこから 5 時間がたったあと", () => {
  const d = tmp()
  const at = new Date("2026-12-01T00:00:00Z")
  expect(fullRunDue(d, at)).toBe(true)
  writeFileSync(join(d, FULL_RUN), at.toISOString())
  expect(fullRunDue(d, new Date(at.getTime() + FULL_RUN_EVERY_MS - 1))).toBe(false)
  expect(fullRunDue(d, new Date(at.getTime() + FULL_RUN_EVERY_MS))).toBe(true)
})

test("ふだんは外すテストだけが落ちたかは、ふだんの回の選びと印の付いたテストで決める", () => {
  const net: NetTests = { go: new Set(["TestPaired"]), e2e: new Set(["pairing.spec.ts"]) }
  const failedWith = (...failures: Failure[]): StepResult[] => [
    { step: "go", ok: true, failures: [], log: "", rerun: "none" },
    ...failures.map((f): StepResult => ({ step: f.step, ok: false, failures: [f], log: "", rerun: "passed" })),
  ]
  const go = (title: string): Failure => ({ step: "go", where: "example.com/m/internal/server", title })
  const e2e = (where: string): Failure => ({ step: "e2e", where, title: "t" })
  const skipped = { e2e: false, net: false }
  expect(beyondNormal(failedWith(go("TestPaired"), e2e("book.spec.ts:3")), skipped, net)).toHaveLength(2)
  expect(beyondNormal(failedWith(e2e("pairing.spec.ts:9")), { e2e: true, net: false }, net)).toHaveLength(1)
  expect(beyondNormal(failedWith(e2e("book.spec.ts:3")), { e2e: true, net: false }, net)).toBeUndefined()
  expect(beyondNormal(failedWith(go("TestBook")), skipped, net)).toBeUndefined()
  expect(beyondNormal(failedWith(go("TestPaired")), { e2e: false, net: true }, net)).toBeUndefined()
  expect(beyondNormal(failedWith({ step: "unit", where: "a.test.ts", title: "x" }), skipped, net)).toBeUndefined()
  expect(beyondNormal([{ step: "go", ok: false, failures: [], log: "", rerun: "none" }], skipped, net)).toBeUndefined()
})

test.skipIf(noFlock)("main を進めるロックは 1 本ずつで、先に持った物が放すまで次は待つ", async () => {
  const { main } = repo()
  const common = join(main, ".git")
  const order: string[] = []
  let release = () => {}
  const held = new Promise<void>(res => {
    release = res
  })
  let took = () => {}
  const taken = new Promise<void>(res => {
    took = res
  })
  const first = withMainLock(common, async () => {
    order.push("first")
    took()
    await held
    order.push("first done")
  })
  await taken
  const second = withMainLock(common, () => order.push("second"))
  await Bun.sleep(200)
  expect(order).toEqual(["first"])
  release()
  await Promise.all([first, second])
  expect(order).toEqual(["first", "first done", "second"])
})

test("e2e の落ちに、はじめの回で止まった所を添える。表に無い落ちには何も添えない", () => {
  const stopped = { "shape-panel.spec.ts:15": "Click @ e2e/helpers/stage-menu.ts:50" }
  expect(stoppedNote("shape-panel.spec.ts:15", stopped)).toBe("（止まった所 Click @ e2e/helpers/stage-menu.ts:50）")
  expect(stoppedNote("smoke.spec.ts:300", stopped)).toBe("")
})

test("テスターの e2e は --reporter を付けず、playwright.config.ts のレポーター（止まった所を書く物）で流す", () => {
  for (const net of [true, false]) expect(e2eStep({ net }).cmd.some(a => a.startsWith("--reporter"))).toBe(false)
})
