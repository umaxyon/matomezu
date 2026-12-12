import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { argvOf, cwdOf, envIn, splitCmdline, statOf } from "../../scripts/proc"

// cmdline は \0 で区切られ、最後にも \0 が付く
test("splitCmdline splits on NUL and drops the last empty one", () => {
  expect(splitCmdline("bun\0a b\0\0")).toEqual(["bun", "a b", ""])
  expect(splitCmdline("bun\0x")).toEqual(["bun", "x"])
})

test("envIn finds a variable by its whole name", () => {
  const environ = "A=1\0AB=2\0B=x=y\0"
  expect(envIn(environ, "A")).toBe("1")
  expect(envIn(environ, "B")).toBe("x=y")
  expect(envIn(environ, "C")).toBeUndefined()
})

// 自分のプロセスを読める。無いプロセスは undefined。/proc の無い所（Windows・macOS）では流さない
test.skipIf(!existsSync("/proc/self"))("reads its own process", () => {
  expect(statOf(process.pid)?.ppid).toBe(process.ppid)
  expect(argvOf(process.pid)?.length).toBeGreaterThan(0)
  expect(cwdOf(process.pid)).toBe(process.cwd())
  expect(statOf(2 ** 22 + 1)).toBeUndefined()
})
