import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { ALL, capped, capResult, capUsable, inSlice, MEM_CAP_MARK, SLICES, sliceLimits } from "../../scripts/mem-cap"

test("上限を付けられない所では、コマンドをそのまま流す", () => {
  expect(capped(["go", "test"], 4, false)).toEqual(["go", "test"])
})

test("上限を付ける形は、systemd のユーザーのスコープで MemoryMax を掛け、終わりに記録を書く", () => {
  const c = capped(["go", "test"], 4, true)
  expect(c.slice(0, 3)).toEqual(["systemd-run", "--user", "--scope"])
  expect(c).toContain("MemoryMax=4G")
  expect(c).toContain("MemorySwapMax=0")
  expect(c).toContain(`--slice=${SLICES.tests.slice}`)
  expect(c.slice(-2)).toEqual(["go", "test"])
})

test("枠の中で動かす形は、段ごとの上限を付けずに枠だけ選ぶ。使えない所ではそのまま", () => {
  expect(inSlice(["claude"], "sessions", true)).toEqual([
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    `--slice=${SLICES.sessions.slice}`,
    "claude",
  ])
  expect(inSlice(["claude"], "sessions", false)).toEqual(["claude"])
})

test("枠どうしの上限の和は、上の matomezu.slice に収まり、テストの枠は go と e2e の段の上限の和を収める", async () => {
  const { E2E_MEM_GB, GO_MEM_GB } = await import("../../scripts/merge-queue")
  expect(SLICES.tests.gb + SLICES.sessions.gb).toBeLessThanOrEqual(ALL.gb)
  expect(GO_MEM_GB + E2E_MEM_GB).toBeLessThanOrEqual(SLICES.tests.gb)
})

test("テストの枠だけに、コアの 2/3 の CPU の上限を置く（1 コアより下げない）", () => {
  expect(sliceLimits("tests", 24)).toEqual(["MemoryMax=22G", "MemorySwapMax=0", "CPUQuota=1600%"])
  expect(sliceLimits("tests", 1)).toContain("CPUQuota=100%")
  expect(sliceLimits("sessions", 24)).toEqual(["MemoryMax=12G", "MemorySwapMax=0"])
})

test("記録の行から、使ったメモリの最大と上限で止められた数を読む", () => {
  expect(capResult(`x\n${MEM_CAP_MARK} peak=1024MB oom_kill=1 max=4GB\n`)).toEqual({
    peakMB: 1024,
    oomKill: 1,
    maxGB: 4,
  })
  expect(capResult("no mark")).toBeUndefined()
})

test.skipIf(!capUsable())("上限を超えたコマンドだけが止められ、終わりの記録に止められた数が出る", () => {
  const [bin = "", ...args] = capped(["sh", "-c", "head -c 3G /dev/zero | tail -n 1"], 1)
  const r = spawnSync(bin, args, { encoding: "utf8" })
  expect(r.status).not.toBe(0)
  expect(capResult(r.stderr)?.oomKill).toBeGreaterThan(0)
  const [okBin = "", ...okArgs] = capped(["sh", "-c", "exit 3"], 1)
  const ok = spawnSync(okBin, okArgs, { encoding: "utf8" })
  expect(ok.status).toBe(3)
  expect(capResult(ok.stderr)?.oomKill).toBe(0)
})
