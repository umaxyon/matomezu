import { expect, test } from "bun:test"
import {
  goneKeyLines,
  goneKeysProblem,
  latestVersion,
  nextSdkVersions,
  sdkVersionProblem,
} from "../../scripts/release/sdk-version"

test("一番新しい版は X.Y.Z の形で数の順に一番大きい物（-rc などの付いた版は数えない）", () => {
  expect(latestVersion(["0.1.9", "0.1.10", "0.2.0-rc.1", "0.1.3"])).toBe("0.1.10")
  expect(latestVersion([])).toBeUndefined()
})

test("1 つだけ上げた版は、0.x からは patch・minor・1.0.0（ユーザーが決めたとき）、1.0 からは minor・major", () => {
  expect(nextSdkVersions("0.1.3")).toEqual(["0.1.4", "0.2.0", "1.0.0"])
  expect(nextSdkVersions("1.2.3")).toEqual(["1.3.0", "2.0.0"])
})

const check = (current: string, differ: string[], raiseReason?: string) =>
  sdkVersionProblem({ current, latest: "0.1.3", differ, gone: [], raiseReason })

test("型が同じで版も同じなら出してよい", () => {
  expect(check("0.1.3", [])).toBeUndefined()
})

test("型が違うのに版を上げていなければ止め、上げる先を出す", () => {
  const problem = check("0.1.3", ["types/index.d.ts"])
  expect(problem).toContain("0.1.4, 0.2.0, 1.0.0 (1.0.0 only when the user decides on 1.0)")
  expect(problem).toContain("types/index.d.ts")
})

test("型が違い、1 つだけ上げていれば出してよい（patch か minor かは上げた人が決める）", () => {
  expect(check("0.1.4", ["types/index.d.ts"])).toBeUndefined()
  expect(check("0.2.0", ["types/index.d.ts"])).toBeUndefined()
})

test("飛ばした・下げた版は止める", () => {
  for (const v of ["0.1.5", "0.3.0", "0.2.1", "1.0.1", "0.1.2"])
    expect(check(v, ["types/index.d.ts"])).toContain("not one step")
})

test("型が同じなのに上げたら止め、訳を言えば通す（意味だけを変えたとき）", () => {
  expect(check("0.2.0", [])).toContain("--raise-reason")
  expect(check("0.2.0", [], "the unit of x is now mm")).toBeUndefined()
})

test("名指してよい id が消えていれば、壊す変更の上げ方（0.x は minor か 1.0.0、1.0 からは major）だけを通す", () => {
  const gone = ["slots @matomezu/base:stage-top"]
  const raised = (latest: string, current: string, raiseReason?: string) =>
    sdkVersionProblem({ current, latest, differ: ["docs/ids.md"], gone, raiseReason })
  expect(raised("0.1.3", "0.1.4")).toContain("slots @matomezu/base:stage-top")
  expect(raised("0.1.3", "0.1.4", "meaning")).toContain("not a breaking raise")
  expect(raised("0.1.3", "0.1.3")).toContain("docs/ids.md")
  expect(raised("0.1.3", "0.2.0")).toBeUndefined()
  expect(raised("0.1.3", "1.0.0")).toBeUndefined()
  expect(raised("1.2.3", "1.3.0")).toContain("not a breaking raise")
  expect(raised("1.2.3", "2.0.0")).toBeUndefined()
})

test("消えた文言の鍵は、どれもリリースの本文に載っていなければ止める（ほかの鍵の頭と同じ字の鍵も見落とさない）", () => {
  const gone = ["@matomezu/art:Add", "@matomezu/art:Add picture"]
  expect(goneKeysProblem([], "")).toBeUndefined()
  expect(goneKeysProblem(gone, `Notes\n\n${goneKeyLines(gone)}\n`)).toBeUndefined()
  expect(goneKeysProblem(gone, goneKeyLines(gone.slice(1)))).toEndWith("\n- `@matomezu/art:Add`")
})
