import { expect, test } from "bun:test"
import { latestReleaseTag, nextPatchTag, parseReleaseTag, versionProblem } from "../../scripts/release/version"

test("版は vX.Y.Z の形だけで、後ろを付けた物や 0 で始まる桁は版でない", () => {
  expect(parseReleaseTag("v0.1.0")).toEqual({ major: 0, minor: 1, patch: 0 })
  expect(parseReleaseTag("v1.10.3")).toEqual({ major: 1, minor: 10, patch: 3 })
  for (const t of ["0.1.0", "v0.1", "v0.1.0-rc.1", "v0.1.0-beta", "v01.1.0", "d13-start", "v0.1.0 "])
    expect(parseReleaseTag(t)).toBeUndefined()
})

test("前の版は、版の形のタグで一番大きい物（文字の順でなく数の順）", () => {
  expect(latestReleaseTag(["v0.9.0", "v0.10.0", "pre-overhaul", "v0.2.5"])).toBe("v0.10.0")
  expect(latestReleaseTag(["d13-start"])).toBeUndefined()
})

test("版を言われなければ Z を 1 上げ、初めては 0.1.0", () => {
  expect(nextPatchTag("v0.3.9")).toBe("v0.3.10")
  expect(nextPatchTag(undefined)).toBe("v0.1.0")
})

test("付ける版は形が正しく、前の版より大きい物だけ", () => {
  expect(versionProblem("v0.1.0", undefined)).toBeUndefined()
  expect(versionProblem("v0.2.0", "v0.1.9")).toBeUndefined()
  expect(versionProblem("v0.1.0-rc.1", undefined)).toContain("not a version")
  expect(versionProblem("v0.1.9", "v0.2.0")).toContain("not newer")
  expect(versionProblem("v0.2.0", "v0.2.0")).toContain("not newer")
})
