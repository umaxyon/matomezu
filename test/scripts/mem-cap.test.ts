import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import {
  ALL,
  adoptCall,
  adoptPlan,
  capped,
  capResult,
  capUsable,
  inSlice,
  MEM_CAP_MARK,
  type Proc,
  RESIDENT_WEIGHT,
  residentInSlice,
  SLICES,
  sliceLimits,
  uncappedNotice,
} from "../../scripts/mem-cap"

test("上限を付けられない所では、コマンドをそのまま流す", () => {
  expect(capped(["go", "test"], 4, false)).toEqual(["go", "test"])
})

test("上限を掛けられない知らせは理由を書き、起こすコマンドはユーザーの systemd が居ないときだけ、数字の id で添える", () => {
  const other = uncappedNotice("Access denied")
  expect(other).toContain("Access denied")
  expect(other).not.toContain("linger")
  const wsl = uncappedNotice("bus", { uid: 1000, distro: "Ubuntu" })
  expect(wsl).toContain("wsl -d Ubuntu -u root loginctl enable-linger 1000\n")
  expect(wsl).toContain("wsl -d Ubuntu -u root systemctl start user@1000.service\n")
  const linux = uncappedNotice("bus", { uid: 1000 })
  expect(linux).toContain("sudo loginctl enable-linger 1000\n")
  expect(linux).not.toContain("PowerShell")
})

test("上限を付ける形は、systemd のユーザーのスコープで MemoryMax を掛け、終わりに記録を書く", () => {
  const c = capped(["go", "test"], 4, true)
  expect(c.slice(0, 3)).toEqual(["systemd-run", "--user", "--scope"])
  expect(c).toContain("MemoryMax=4G")
  expect(c).toContain("MemorySwapMax=0")
  expect(c).toContain(`--slice=${SLICES.tests.slice}`)
  expect(c.slice(-2)).toEqual(["go", "test"])
})

test("枠の中で動かす形は、段ごとの上限を付けずに枠だけ選び、上限で止められたプロセスだけを止める。使えない所ではそのまま", () => {
  expect(inSlice(["claude"], "sessions", true)).toEqual([
    "systemd-run",
    "--user",
    "--scope",
    "--quiet",
    `--slice=${SLICES.sessions.slice}`,
    "-p",
    "OOMPolicy=continue",
    "claude",
  ])
  expect(inSlice(["claude"], "sessions", false)).toEqual(["claude"])
})

test("開発の常駐は、セッションの枠の中で CPU の重みを付けて起こす", () => {
  const c = residentInSlice(["serve"], true)
  expect(c).toContain(`--slice=${SLICES.sessions.slice}`)
  expect(c.slice(-3)).toEqual(["-p", `CPUWeight=${RESIDENT_WEIGHT}`, "serve"])
  expect(residentInSlice(["serve"], false)).toEqual(["serve"])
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
  expect(capResult(`x\n${MEM_CAP_MARK} peak=1024MB oom_kill=1 oom=1 max=4GB\n`)).toEqual({
    peakMB: 1024,
    oomKill: 1,
    oom: 1,
    maxGB: 4,
  })
  expect(capResult("no mark")).toBeUndefined()
})

test.skipIf(!capUsable())("上限を超えたコマンドだけが止められ、終わりの記録に止められた数が出る", () => {
  const [bin = "", ...args] = capped(["sh", "-c", "head -c 3G /dev/zero | tail -n 1"], 1)
  const r = spawnSync(bin, args, { encoding: "utf8" })
  expect(r.status).not.toBe(0)
  expect(capResult(r.stderr)?.oomKill).toBeGreaterThan(0)
  expect(capResult(r.stderr)?.oom).toBeGreaterThan(0)
  const [okBin = "", ...okArgs] = capped(["sh", "-c", "exit 3"], 1)
  const ok = spawnSync(okBin, okArgs, { encoding: "utf8" })
  expect(ok.status).toBe(3)
  expect(capResult(ok.stderr)?.oomKill).toBe(0)
})

const OUT = "/init.scope"
const proc = (pid: number, ppid: number, argv: string[], o: Partial<Proc> = {}): Proc => ({
  pid,
  ppid,
  argv,
  cwd: "/repo/wt1",
  cgroup: OUT,
  ...o,
})
const ours = (cwd: string) => cwd.startsWith("/repo/")

test("枠の外のセッションは、頭と、頭と同じ所にいる子孫を、まとめて 1 つの scope へ移す", () => {
  const procs = [
    proc(10, 1, ["bash"]),
    proc(11, 10, ["claude"]),
    proc(12, 11, ["bun", "mcp"]),
    proc(13, 12, ["node"]),
    proc(14, 11, ["bun", "test"], { cgroup: `/user.slice/${ALL.slice}/${SLICES.tests.slice}/x.scope` }),
    proc(15, 14, ["go"], { cgroup: `/user.slice/${ALL.slice}/${SLICES.tests.slice}/x.scope` }),
  ]
  expect(adoptPlan(procs, ours)).toEqual([{ unit: "matomezu-session-11.scope", pids: [11, 12, 13] }])
})

test("codex は包む matomezu run を頭にして移し、常駐の matomezu serve は拾わない", () => {
  const procs = [
    proc(20, 1, ["/home/u/.local/bin/matomezu", "run", "codex"]),
    proc(21, 20, ["/home/u/.local/bin/codex"]),
    proc(30, 1, ["/repo/.dev-home/matomezu", "serve"]),
  ]
  expect(adoptPlan(procs, ours)).toEqual([{ unit: "matomezu-session-20.scope", pids: [20, 21] }])
})

test("すでに matomezu.slice の下にいる物と、ほかのリポジトリの物は移さない", () => {
  const procs = [
    proc(40, 1, ["claude"], { cgroup: `/user.slice/${ALL.slice}/${SLICES.sessions.slice}/run-1.scope` }),
    proc(41, 1, ["claude"], { cwd: "/other/project" }),
  ]
  expect(adoptPlan(procs, ours)).toEqual([])
})

test("移す呼び出しは、セッションの枠の下に、上限で止められたプロセスだけを止める scope を作る", () => {
  const call = adoptCall({ unit: "matomezu-session-11.scope", pids: [11, 12] })
  expect(call.slice(0, 2)).toEqual(["busctl", "--user"])
  expect(call.join(" ")).toContain(
    `matomezu-session-11.scope fail 3 PIDs au 2 11 12 Slice s ${SLICES.sessions.slice} OOMPolicy s continue 0`,
  )
})
