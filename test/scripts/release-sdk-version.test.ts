import { expect, test } from "bun:test"
import { latestVersion, nextSdkVersions, sdkVersionProblem } from "../../scripts/release/sdk-version"

test("一番新しい版は X.Y.Z の形で数の順に一番大きい物（-rc などや試しの版の形でない物は数えない）", () => {
  expect(latestVersion(["0.1.9", "0.1.10", "0.2.0-rc.1", "0.1.3"])).toBe("0.1.10")
  expect(latestVersion([])).toBeUndefined()
})

test("1 つだけ上げた版は patch・minor・major（0.x からの 1.0.0 はユーザーが決めたとき）", () => {
  expect(nextSdkVersions("0.1.3")).toEqual(["0.1.4", "0.2.0", "1.0.0"])
  expect(nextSdkVersions("1.2.3")).toEqual(["1.2.4", "1.3.0", "2.0.0"])
})

const check = (current: string, differ: string[], raiseReason?: string) =>
  sdkVersionProblem({ current, latest: "0.1.3", differ, raiseReason })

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
