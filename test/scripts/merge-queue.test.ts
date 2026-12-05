import { afterEach, expect, setDefaultTimeout, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { capUsable } from "../../scripts/mem-cap"
import {
  type Attempt,
  attempt,
  beyondNormal,
  bunComplete,
  bunFailures,
  type Candidate,
  candidateOf,
  collect,
  describePlan,
  e2eStep,
  errorLines,
  type Failure,
  FULL_RUN,
  FULL_RUN_EVERY_MS,
  fastForward,
  fullRunDue,
  GENERATED,
  gather,
  git,
  goFailures,
  historyLine,
  NET_SCREEN,
  type NetTests,
  type NetTouch,
  netTouchOf,
  notifyOnce,
  type Plan,
  playwrightFailures,
  pushMain,
  type Regenerate,
  type Report,
  rebuildsFor,
  reportFor,
  resultOf,
  runStep,
  type Stacked,
  type Step,
  type StepResult,
  type Steps,
  stack,
  stepsFor,
  stoppedNote,
  succeeded,
  summary,
  testAll,
  UNREAD_BY_TESTS,
  unreadByTests,
  withMainLock,
} from "../../scripts/merge-queue"

// このファイルのテストの多くは一時のリポジトリで git を何十回も呼び、時間は git の立ち上がりで決まる（ふだん 1 本 0.2〜0.3 秒）。
// 機械全体が詰まると立ち上がりが 20 倍ほど遅れ、5 秒の既定で落ちてキューのブランチが外れた（M-0334）。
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

// 作り直しの手。呼ばれたら calls に積み、ok なら GENERATED に決まった中身を書く
function fakeRegenerate(ok: boolean) {
  const calls: string[] = []
  const regenerate: Regenerate = queue => {
    calls.push(queue)
    if (ok) writeFileSync(join(queue, GENERATED.path), "rebuilt\n")
    return { ok, log: "/logs/regenerate.log" }
  }
  return { calls, regenerate }
}
// 作り直しても GENERATED が変わらない手（重ねた物がソースと合っている）
const unchanged: Regenerate = () => ({ ok: true, log: "/logs/regenerate.log" })

test("ブランチに main を取り込み、マージのコミットのはじめの親はブランチ。ブランチの ref は動かない", () => {
  const r = repo()
  const b1 = r.branch("b1", "b1.txt", "1\n")
  const advanced = r.commit("m.txt", "m\n", "main moves")
  const s = stack(r.queue, advanced, [b1], unchanged)
  expect(s.onTip).toEqual([b1])
  expect(git(r.queue, "rev-parse", `${s.tip}^1`)).toBe(b1.sha)
  expect(git(r.queue, "rev-parse", `${s.tip}^2`)).toBe(advanced)
  expect(git(r.main, "rev-parse", "b1")).toBe(b1.sha)
})

test("main を含むブランチはそのまま重ね、main に入っている物は入っていたとする", () => {
  const r = repo()
  const base = git(r.main, "rev-parse", "HEAD")
  const b1 = r.branch("b1", "b1.txt", "1\n")
  const s = stack(r.queue, base, [b1, { name: "main", sha: base }], unchanged)
  expect(s.tip).toBe(b1.sha)
  expect(s.already).toEqual([{ name: "main", sha: base }])
})

test("衝突したブランチは外し、ファイルを返し、取り込み専用の worktree はきれいなまま残りを重ねる", () => {
  const r = repo()
  const b1 = r.branch("b1", "a.txt", "one\n")
  const b2 = r.branch("b2", "a.txt", "two\n")
  const b3 = r.branch("b3", "c.txt", "3\n")
  const base = git(r.main, "rev-parse", "HEAD")
  const s = stack(r.queue, base, [b1, b2, b3], unchanged)
  expect(s.conflicts).toEqual([{ ...b2, files: ["a.txt"] }])
  expect(s.onTip.map(c => c.name)).toEqual(["b1", "b3"])
  expect(git(r.queue, "status", "--porcelain")).toBe("")
  expect(git(r.queue, "rev-parse", "HEAD")).toBe(s.tip)
})

// main と b1 が GENERATED を変えた一時のリポジトリ。lines は各行の中身（行が違えば、きれいにマージできる）
function generatedOnBoth(mainLines: string[], branchLines: string[]) {
  const r = repo()
  r.commit(GENERATED.path, "x\n1\n2\n3\nz\n", "generated")
  const b1 = r.branch("b1", GENERATED.path, `${branchLines.join("\n")}\n`)
  const base = r.commit(GENERATED.path, `${mainLines.join("\n")}\n`, "main generated")
  return { r, b1, base }
}

test("衝突したのが GENERATED だけなら作り直して重ね、マージのコミットはいつもの形", () => {
  const { r, b1, base } = generatedOnBoth(["m", "1", "2", "3", "z"], ["b", "1", "2", "3", "z"])
  const f = fakeRegenerate(true)
  const s = stack(r.queue, base, [b1], f.regenerate)
  expect(f.calls).toEqual([r.queue])
  expect(s.onTip).toEqual([b1])
  expect(s.regenerated).toEqual([b1])
  expect(s.conflicts).toEqual([])
  expect(git(r.queue, "rev-parse", `${s.tip}^1`)).toBe(b1.sha)
  expect(git(r.queue, "rev-parse", `${s.tip}^2`)).toBe(base)
  expect(git(r.queue, "log", "-1", "--format=%B", s.tip)).toBe(`Merge main (${base.slice(0, 8)}) into b1`)
  expect(readFileSync(join(r.queue, GENERATED.path), "utf8")).toBe("rebuilt\n")
  expect(git(r.queue, "status", "--porcelain")).toBe("")
})

test("GENERATED とほかのファイルが衝突したら作り直さずに外す", () => {
  const r = repo()
  r.commit(GENERATED.path, "x\n", "generated")
  git(r.main, "checkout", "-q", "-b", "b1", "main")
  r.commit(GENERATED.path, "b\n", "b1 generated")
  const b1 = { name: "b1", sha: r.commit("a.txt", "b\n", "b1 a") }
  git(r.main, "checkout", "-q", "main")
  r.commit(GENERATED.path, "m\n", "main generated")
  const base = r.commit("a.txt", "m\n", "main a")
  const f = fakeRegenerate(true)
  const s = stack(r.queue, base, [b1], f.regenerate)
  expect(f.calls).toEqual([])
  expect(s.conflicts).toEqual([{ ...b1, files: ["a.txt", GENERATED.path] }])
  expect(s.tip).toBe(base)
})

test("作り直せなければ外してログを返し、取り込み専用の worktree はきれいなまま", () => {
  const { r, b1, base } = generatedOnBoth(["m", "1", "2", "3", "z"], ["b", "1", "2", "3", "z"])
  const s = stack(r.queue, base, [b1], fakeRegenerate(false).regenerate)
  expect(s.conflicts).toEqual([{ ...b1, files: [GENERATED.path], why: "/logs/regenerate.log" }])
  expect(s.onTip).toEqual([])
  expect(git(r.queue, "status", "--porcelain")).toBe("")
  expect(git(r.queue, "rev-parse", "HEAD")).toBe(base)
})

test("きれいにマージできても、GENERATED がソースと食い違えば作り直してマージのコミットに含め、合っていれば重ねない", () => {
  const { r, b1, base } = generatedOnBoth(["m", "1", "2", "3", "z"], ["x", "1", "2", "3", "b"])
  const f = fakeRegenerate(true)
  const s = stack(r.queue, base, [b1], f.regenerate)
  expect(f.calls).toEqual([r.queue])
  expect(s.regenerated).toEqual([b1])
  expect(git(r.queue, "show", `${s.tip}:${GENERATED.path}`)).toBe("rebuilt")
  expect(git(r.queue, "rev-list", "--count", `${b1.sha}..${s.tip}`)).toBe("2")
  expect(git(r.queue, "rev-parse", `${s.tip}^1`)).toBe(b1.sha)
  expect(git(r.queue, "log", "-1", "--format=%B", s.tip)).toBe(`Merge main (${base.slice(0, 8)}) into b1`)

  const b2 = r.branch("b2", "b2.txt", "2\n")
  const fresh = stack(r.queue, base, [b2], unchanged)
  expect(fresh.regenerated).toEqual([])
  expect(fresh.tip).toBe(b2.sha)
})

test("GENERATED に触れないブランチでも、重ねた物がソースと食い違えば作り直す", () => {
  const r = repo()
  r.commit(GENERATED.path, "old\n", "generated")
  const b1 = r.branch("b1", "src.txt", "1\n")
  const base = r.commit("m.txt", "m\n", "main moves")
  const s = stack(r.queue, base, [b1], fakeRegenerate(true).regenerate)
  expect(s.regenerated).toEqual([b1])
  expect(git(r.queue, "show", `${s.tip}:${GENERATED.path}`)).toBe("rebuilt")
  expect(git(r.queue, "rev-parse", `${s.tip}^1`)).toBe(b1.sha)
  expect(git(r.queue, "rev-parse", `${s.tip}^2`)).toBe(base)
  expect(git(r.queue, "status", "--porcelain")).toBe("")
})

test("main を含むブランチの GENERATED が食い違えば、ブランチの上に作り直しのコミットを重ね、ブランチの ref は動かない", () => {
  const r = repo()
  const base = r.commit(GENERATED.path, "old\n", "generated")
  const b1 = r.branch("b1", "src.txt", "1\n")
  const s = stack(r.queue, base, [b1], fakeRegenerate(true).regenerate)
  expect(s.onTip).toEqual([b1])
  expect(s.regenerated).toEqual([b1])
  expect(git(r.queue, "rev-parse", `${s.tip}^`)).toBe(b1.sha)
  expect(git(r.queue, "log", "-1", "--format=%B", s.tip)).toBe(`Regenerate ${GENERATED.path} on b1`)
  expect(git(r.queue, "show", `${s.tip}:${GENERATED.path}`)).toBe("rebuilt")
  expect(git(r.main, "rev-parse", "b1")).toBe(b1.sha)
})

test("衝突が無く作り直せなければ、重ねた物のまま進む", () => {
  const r = repo()
  const b1 = r.branch("b1", "b1.txt", "1\n")
  const base = r.commit("m.txt", "m\n", "main moves")
  const s = stack(r.queue, base, [b1], fakeRegenerate(false).regenerate)
  expect(s.onTip).toEqual([b1])
  expect(s.conflicts).toEqual([])
  expect(s.regenerated).toEqual([])
  expect(git(r.queue, "rev-parse", `${s.tip}^1`)).toBe(b1.sha)
  expect(git(r.queue, "status", "--porcelain")).toBe("")
})

test("main が重ねたあとに進んでいれば ff せず moved、追跡するファイルに未コミットがあれば dirty", () => {
  const r = repo()
  const b1 = r.branch("b1", "b1.txt", "1\n")
  const base = git(r.main, "rev-parse", "HEAD")
  const s = stack(r.queue, base, [b1], unchanged)
  r.commit("m.txt", "m\n", "main moves")
  expect(fastForward(r.main, base, s.tip)).toBe("moved")

  const now = git(r.main, "rev-parse", "HEAD")
  const again = stack(r.queue, now, [b1], unchanged)
  writeFileSync(join(r.main, "a.txt"), "edited\n")
  expect(fastForward(r.main, now, again.tip)).toBe("dirty")
  git(r.main, "checkout", "-q", "--", "a.txt")
  expect(fastForward(r.main, now, again.tip)).toBe("done")
  expect(git(r.main, "rev-parse", "HEAD")).toBe(again.tip)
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

test("lint と typecheck は誤りの行を少しだけ返す", () => {
  const out = Array.from({ length: 9 }, (_, i) => `web/src/x.ts(${i},1): error TS2322: bad`).join("\n")
  expect(errorLines("typecheck", out)).toHaveLength(5)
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

test("<ブランチ>:<sha> はその sha を、ブランチだけならブランチの先を入れる", () => {
  const { main } = repo()
  const first = git(main, "rev-parse", "HEAD")
  git(main, "branch", "feat")
  git(main, "commit", "-q", "--allow-empty", "-m", "more")
  git(main, "branch", "-f", "feat", "HEAD")
  expect(candidateOf(main, `feat:${first}`)).toEqual({ name: "feat", sha: first })
  expect(candidateOf(main, "feat")).toEqual({ name: "feat", sha: git(main, "rev-parse", "HEAD") })
})

test("落ちたブランチは重ねた main とログの置き場を添え、main の側の都合は落ちと分けて返す", () => {
  const lines = summary({
    outcomes: [
      {
        name: "a",
        sha: "a".repeat(40),
        kind: "failed",
        base: "b".repeat(40),
        logs: "/q/x",
        why: ["unit: t.test.ts t"],
      },
      { name: "c", sha: "c".repeat(40), kind: "main-side", why: "main の worktree に未コミット" },
    ],
    regenerated: [],
    flaky: [],
    rebuilt: [],
  })
  expect(lines).toEqual([
    "落ちた: a（main bbbbbbbb に重ねた。ログ /q/x）",
    "  unit: t.test.ts t",
    "main の側で止めた: c（main の worktree に未コミット）",
  ])
})

test("要約に、テストを流した回の流した物を、同じ物は 1 行にまとめて出す", () => {
  const ran: Plan[] = [
    { e2e: false, net: false, full: false },
    { e2e: false, net: false, full: false },
    { e2e: true, net: false, full: false },
    { e2e: true, net: true, full: true },
  ]
  const lines = summary({ outcomes: [], regenerated: [], flaky: [], rebuilt: [], ran }).filter(l =>
    l.startsWith("流した物"),
  )
  expect(lines).toEqual([
    "流した物: e2eとホストをまたぐテストを外した",
    "流した物: ホストをまたぐテストを外した",
    `流した物: ${describePlan({ e2e: true, net: true, full: true })}`,
  ])
  expect(describePlan({ e2e: true, net: true, full: false })).toBe("全部")
})

test("履歴の 1 行は時刻・ブランチ・sha・行き先・理由をタブで区切る", () => {
  const at = new Date("2026-01-02T03:04:05Z")
  const sha = "a".repeat(40)
  expect(historyLine({ name: "a", sha, kind: "merged" }, at)).toBe("2026-01-02T03:04:05.000Z\ta\taaaaaaaa\tmerged\t")
  const tail = (o: Parameters<typeof historyLine>[0]) => historyLine(o, at).split("\t").slice(3)
  expect(tail({ name: "a", sha, kind: "conflict", files: ["x.ts", "y.ts"] })).toEqual(["conflict", "x.ts y.ts"])
  expect(tail({ name: "a", sha, kind: "failed", base: sha, logs: "/l", why: ["unit: t", "go: u"] })).toEqual([
    "failed",
    "unit: t ログ /l",
  ])
})

const cand = (name: string): Candidate => ({ name, sha: name.repeat(40) })
const stackedOf = (onTip: Candidate[]): Stacked => ({ tip: "t", onTip, already: [], conflicts: [], regenerated: [] })
const failedOf = (onTip: Candidate[]): Attempt => ({
  kind: "failed",
  stacked: stackedOf(onTip),
  base: "b".repeat(40),
  logs: "/l",
  results: [
    {
      step: "unit",
      ok: false,
      failures: [{ step: "unit", where: "t.test.ts", title: "x" }],
      log: "/l/unit.log",
      rerun: "passed",
    },
  ],
})

test("重ねて落ちたら 1 件ずつ試し、落ちた物に重ねた main とログを付け、途中で main の側で止まれば残りも止めた物とする", async () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map(cand) as [Candidate, Candidate, Candidate, Candidate]
  const tries: Record<string, Attempt> = {
    a: { kind: "merged", stacked: stackedOf([a]) },
    b: failedOf([b]),
    c: { kind: "stopped", reason: "dirty", stacked: stackedOf([c]) },
  }
  const r = await collect(failedOf([a, b, c, d]), async x => tries[x.name] as Attempt)
  expect(r.outcomes.map(o => [o.name, o.kind])).toEqual([
    ["a", "merged"],
    ["b", "failed"],
    ["c", "main-side"],
    ["d", "main-side"],
  ])
  expect(r.outcomes[1]).toMatchObject({
    base: "b".repeat(40),
    logs: "/l",
    why: ["unit: t.test.ts x（流し直しで通った。揺れの疑い）"],
  })
  expect(r.outcomes[3]).toMatchObject({ why: "dirty" })
})

test("入ったか入っていた物だけで、push に失敗していなければ、うまくいった", () => {
  const base = { regenerated: [], flaky: [], rebuilt: [] }
  const merged = { ...cand("a"), kind: "merged" as const }
  expect(succeeded({ ...base, outcomes: [merged, { ...cand("b"), kind: "already" }] })).toBe(true)
  expect(succeeded({ ...base, outcomes: [merged], pushed: { ok: false, why: "x" } })).toBe(false)
  expect(succeeded({ ...base, outcomes: [{ ...cand("a"), kind: "main-side", why: "x" }] })).toBe(false)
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
      "scripts/merge-request.ts AGENT.md",
      "scripts/merge-request.ts folder",
      "scripts/merge-request.ts shiteki-kaizen.md",
    ].sort(),
  )
})

const passed: StepResult[] = [{ step: "fake", ok: true, failures: [], log: "", rerun: "none" }]

test.skipIf(noFlock)(
  "テストのあと main がテストの結果を変えない物だけで進んでいれば、流し直さずに重ね直して入れる",
  async () => {
    const r = repo()
    r.commit("docs/concept.md", "a\n", "docs")
    const b1 = r.branch("b1", "b1.txt", "1\n")
    let runs = 0
    const a = await attempt({ main: r.main, queue: r.queue, logs: tmp() }, [b1], async () => {
      if (runs++ === 0) r.commit("docs/concept.md", "b\n", "docs moves")
      return passed
    })
    expect(runs).toBe(1)
    expect(a.kind).toBe("merged")
    expect(readFileSync(join(r.main, "docs/concept.md"), "utf8")).toBe("b\n")
    expect(readFileSync(join(r.main, "b1.txt"), "utf8")).toBe("1\n")
  },
)

test.skipIf(noFlock)("テストのあと main がほかの物で進んでいれば、重ね直してテストを流し直す", async () => {
  const r = repo()
  const b1 = r.branch("b1", "b1.txt", "1\n")
  let runs = 0
  const a = await attempt({ main: r.main, queue: r.queue, logs: tmp() }, [b1], async () => {
    if (runs++ === 0) r.commit("m.ts", "m\n", "code moves")
    return passed
  })
  expect(runs).toBe(2)
  expect(a.kind).toBe("merged")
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

// 止めるのはプロセスのグループごと（キューは Linux で動く）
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

test.skipIf(noFlock)(
  "全部を流す回が通ったら始まりの時刻を残し、5 時間のうちは差分で選ぶ。落ちた回は残さない",
  async () => {
    const r = repo()
    const logs = tmp()
    const plans: Plan[] = []
    const record = (results: StepResult[]) => async (_q: string, _l: string, plan: Plan) => {
      plans.push(plan)
      return results
    }
    const t0 = new Date("2026-12-01T00:00:00Z")
    const failed: StepResult[] = [{ step: "fake", ok: false, failures: [], log: "", rerun: "none" }]
    const b1 = r.branch("b1", "scripts/x.ts", "1\n")
    expect((await attempt({ main: r.main, queue: r.queue, logs }, [b1], record(failed), () => t0)).kind).toBe("failed")
    expect(existsSync(join(logs, FULL_RUN))).toBe(false)
    expect((await attempt({ main: r.main, queue: r.queue, logs }, [b1], record(passed), () => t0)).kind).toBe("merged")
    expect(readFileSync(join(logs, FULL_RUN), "utf8")).toBe(t0.toISOString())
    const b2 = r.branch("b2", "scripts/x.ts", "2\n")
    const later = new Date(t0.getTime() + 60_000)
    await attempt({ main: r.main, queue: r.queue, logs }, [b2], record(passed), () => later)
    const full = { e2e: true, net: true, full: true, normal: { e2e: true, net: false } }
    expect(plans).toEqual([full, full, { e2e: false, net: false, full: false }])
    expect(readFileSync(join(logs, FULL_RUN), "utf8")).toBe(t0.toISOString())
  },
)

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

test("全部を流す回の落ちは、同じ物を 1 回だけ知らせる", () => {
  const d = tmp()
  const a: Failure = { step: "go", where: "p", title: "TestA" }
  const b: Failure = { step: "e2e", where: "x.spec.ts:1", title: "t" }
  expect(notifyOnce(d, [a])).toEqual([a])
  expect(notifyOnce(d, [a, b])).toEqual([b])
  expect(notifyOnce(d, [a, b])).toEqual([])
  const lines = summary({ outcomes: [], regenerated: [], flaky: [], rebuilt: [], fullOnly: [a, b], notify: [b] })
  expect(lines.filter(l => l.startsWith("次: main_manager"))).toHaveLength(1)
  expect(lines.some(l => l.startsWith("全部を流した回で、ふだんは外すテストだけが落ちた（入れた）"))).toBe(true)
})

test.skipIf(noFlock)(
  "全部を流す回で、ふだんは外すテストだけが落ちたら入れて返し、全部を流した記録は残さない",
  async () => {
    const r = repo()
    const logs = tmp()
    const e2eOnly: StepResult[] = [
      {
        step: "e2e",
        ok: false,
        failures: [{ step: "e2e", where: "book.spec.ts:3", title: "t" }],
        log: "",
        rerun: "passed",
      },
    ]
    r.commit("scripts/x.ts", "0\n", "x")
    const b2 = r.branch("b2", "scripts/x.ts", "2\n")
    const a = await attempt({ main: r.main, queue: r.queue, logs }, [b2], async () => e2eOnly)
    expect(a.kind).toBe("merged")
    expect(a.kind === "merged" && a.fullOnly).toEqual(e2eOnly[0]?.failures)
    expect(existsSync(join(logs, FULL_RUN))).toBe(false)
    // ふだんも流すテスト（新しいファイルを足した回の e2e）が落ちたら外す
    const b3 = r.branch("b3", "scripts/y.ts", "3\n")
    expect((await attempt({ main: r.main, queue: r.queue, logs }, [b3], async () => e2eOnly)).kind).toBe("failed")
  },
)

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

test("ロックを取った回は、並んでいるほかの頼みを、並んだ順に一緒に重ねる（自分・結果の書いてある頼み・同じブランチの頼みは除く）", () => {
  const common = mkdtempSync(join(tmpdir(), "merge-queue-gather-"))
  dirs.push(common)
  mkdirSync(join(common, "merge-queue", "requests"), { recursive: true })
  const req = (pid: number, branch: string) => ({
    branch,
    sha: String(pid).repeat(40),
    worktree: `/w/${pid}`,
    pid,
    at: `2026-01-01T00:00:0${7 - pid}Z`,
  })
  writeFileSync(resultOf(common, 3), "{}")
  const queued = [
    req(1, "feat/me"),
    req(2, "feat/a"),
    req(3, "feat/done"),
    req(4, "feat/mine"),
    req(5, "feat/a"),
    req(6, "feat/b"),
  ]
  const got = gather(common, resultOf(common, 1), [{ name: "feat/mine", sha: "x" }], queued)
  expect(got.map(g => g.candidate.name)).toEqual(["feat/b", "feat/a"])
  expect(got.map(g => g.result)).toEqual([resultOf(common, 6), resultOf(common, 5)])
})

test("一緒に流した頼みには、そのブランチの行き先と作り直して重ねた物だけを返し、行き先の無いブランチは main-side にする", () => {
  const report: Report = {
    outcomes: [
      { name: "feat/a", sha: "1", kind: "merged" },
      { name: "feat/b", sha: "2", kind: "failed", base: "m", logs: "/l", why: ["unit"] },
    ],
    regenerated: [{ name: "feat/a", sha: "1" }],
    flaky: [],
    pushed: { ok: true },
    rebuilt: ["web"],
  }
  expect(reportFor(report, [{ name: "feat/b", sha: "2" }])).toEqual({
    ...report,
    outcomes: report.outcomes.slice(1),
    regenerated: [],
  })
  expect(reportFor(report, [{ name: "feat/a", sha: "1" }]).regenerated).toEqual([{ name: "feat/a", sha: "1" }])
  expect(reportFor(report, [{ name: "feat/c", sha: "9" }]).outcomes.map(o => o.kind)).toEqual(["main-side"])
})

test("e2e の落ちに、はじめの回で止まった所を添える。表に無い落ちには何も添えない", () => {
  const stopped = { "shape-panel.spec.ts:15": "Click @ e2e/helpers/stage-menu.ts:50" }
  expect(stoppedNote("shape-panel.spec.ts:15", stopped)).toBe("（止まった所 Click @ e2e/helpers/stage-menu.ts:50）")
  expect(stoppedNote("smoke.spec.ts:300", stopped)).toBe("")
})

test("キューの e2e は --reporter を付けず、playwright.config.ts のレポーター（止まった所を書く物）で流す", () => {
  for (const net of [true, false]) expect(e2eStep({ net }).cmd.some(a => a.startsWith("--reporter"))).toBe(false)
})
