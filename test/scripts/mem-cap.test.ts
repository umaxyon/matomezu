import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { capped, capResult, capUsable, MEM_CAP_MARK } from "../../scripts/mem-cap"

test("上限を付けられない所では、コマンドをそのまま流す", () => {
  expect(capped(["go", "test"], 4, false)).toEqual(["go", "test"])
})

test("上限を付ける形は、systemd のユーザーのスコープで MemoryMax を掛け、終わりに記録を書く", () => {
  const c = capped(["go", "test"], 4, true)
  expect(c.slice(0, 3)).toEqual(["systemd-run", "--user", "--scope"])
  expect(c).toContain("MemoryMax=4G")
  expect(c).toContain("MemorySwapMax=0")
  expect(c.slice(-2)).toEqual(["go", "test"])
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
