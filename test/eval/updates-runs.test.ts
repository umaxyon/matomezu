// GitHub で流す環境の決め方と、結果の合わせ方
import { expect, test } from "bun:test"
import type { Found } from "../../eval/environments/updates/check"
import {
  cleanRuns,
  isVersion,
  keeps,
  LINKED,
  mergeRuns,
  ON_GITHUB,
  plan,
  type Run,
} from "../../eval/environments/updates/runs"
import { TARGETS } from "../../eval/environments/updates/targets"

const AT = "2027-01-10T00:00:00.000Z"
const run = (over: Partial<Run> = {}): Run => ({
  version: "1.2.3",
  failed: [],
  at: AT,
  commit: "abcdef0",
  mark: "a",
  ...over,
})
const clean = (got: unknown) => cleanRuns(got, Date.parse(AT))
const report = (version?: string) => ({
  at: AT,
  commit: "c",
  found: ON_GITHUB.map(t => ({ id: t.id, version }) as Found),
})
const all = Object.fromEntries(ON_GITHUB.map(t => [t.id, run()]))

test("GitHub で流す環境は、見回りの環境にある", () => {
  const ids = TARGETS.map(t => t.id)
  expect(ON_GITHUB.filter(t => !ids.includes(t.id))).toEqual([])
})

test("新しい版・変わったつながり・結果の無い環境だけを流す。手で始めたら全部", () => {
  const ids = (...args: Parameters<typeof plan>) => plan(...args).map(p => p.id)
  const every = ON_GITHUB.map(t => t.id as string)
  expect(ids(report("1.2.3"), all, "a", false)).toEqual([])
  expect(ids(report("1.2.3"), all, "a", true)).toEqual(every)
  expect(ids(report("1.2.4"), all, "a", false)).toEqual(every)
  expect(ids(report("1.2.3"), all, "b", false)).toEqual(every)
  const { "codex-terminal-mac": _, ...rest } = all
  expect(ids(report("1.2.3"), rest, "a", false)).toEqual(["codex-terminal-mac"])
})

test("版の形でない字は、流す物にも結果にも入れない", () => {
  expect(["1.2.3", "v2.7.0", "1.5.5-R11585.1", "0.181.0-alpha.2", "26.1218.20922.0"].every(isVersion)).toBe(true)
  expect(["1.2", "1.2.3.4.5", "1.2.3; ls", "1.2.3\n", "../1.2.3", "$(ls)", undefined].some(isVersion)).toBe(false)
  expect(plan(report("1.2.3$(ls)"), {}, "a", true)).toEqual([])
})

test("GitHub から読んだ結果は、形の合う物だけを残す", () => {
  const id = "codex-terminal-mac"
  expect(clean({ [id]: { ...run({ failed: ["reopen"] }), more: "x" }, other: run() })).toEqual({
    [id]: run({ failed: ["reopen"] }),
  })
  const bad = [
    { version: "x" },
    { failed: ["ほかの字"] },
    { failed: ["toString"] },
    { at: "きのう" },
    { at: "2027-01-10T02:00:00.000Z" },
    { commit: "main" },
    { mark: undefined },
  ]
  for (const over of bad) expect(clean({ [id]: { ...run(), ...over } })).toEqual({})
  expect([null, [], "x", {}].map(got => clean(got))).toEqual([{}, {}, {}, {}])
})

test("手元と GitHub の結果は、環境ごとに新しい方を採る", () => {
  const old = run({ at: "2027-01-09T00:00:00.000Z", version: "1.0.0" })
  expect(mergeRuns({ a: old, b: run() }, { a: run(), b: old, c: old })).toEqual({ a: run(), b: run(), c: old })
})

test("つながりに関わる所は、どれもリポジトリにある", () => {
  const got = LINKED.map(p => Bun.spawnSync(["git", "ls-files", "--", p]).stdout.length > 0)
  expect(got).toEqual(LINKED.map(() => true))
})

test("未対応の段は、決まった字だけを残す", () => {
  const id = "codex-terminal-mac"
  expect(clean({ [id]: run({ unsupported: ["clear"], works: [] }) })).toEqual({ [id]: run({ unsupported: ["clear"] }) })
  expect(clean({ [id]: { ...run(), unsupported: ["ほかの字"] } })).toEqual({})
  expect(clean({ [id]: { ...run(), works: "clear" } })).toEqual({})
})

test("GitHub に残す物は、合格の回は表と返事が出た所の画面だけ。不合格の回は、窓の写しと記録も", () => {
  const always = ["result.md", "window.png", "screen-permit-asked.txt"]
  const fell = [
    "window-1.png",
    "window-permit.png",
    "window-step-03-click-453-361.png",
    "app-1798905345453.log",
    "resident.log",
  ]
  expect([...always, ...fell, "model.jsonl"].filter(f => keeps(f, false))).toEqual(always)
  expect([...always, ...fell, "model.jsonl"].filter(f => keeps(f, true))).toEqual([...always, ...fell])
})
