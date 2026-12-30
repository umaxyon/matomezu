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
  RESIDENT_SLICE,
  residentPlan,
  residentScope,
  SLICES,
  sliceLimits,
  uncappedNotice,
  unlimitedSessions,
} from "../../scripts/mem-cap"
import { residentOf } from "../../scripts/proc"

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

test("枠の中で動かす形は、上限で止められたプロセスだけを止め、セッションの scope だけに 1 つずつの上限を付ける。使えない所ではそのまま", () => {
  const head = ["systemd-run", "--user", "--scope", "--quiet"]
  const tests = [...head, `--slice=${SLICES.tests.slice}`, "-p", "OOMPolicy=continue", "bun"]
  expect(inSlice(["bun"], "tests", true)).toEqual(tests)
  const session = inSlice(["claude"], "sessions", true)
  expect(session).toContain(`--slice=${SLICES.sessions.slice}`)
  expect(session).toContain(`MemoryMax=${SLICES.sessions.scope.gb}G`)
  expect(session).toContain(`TasksMax=${SLICES.sessions.scope.tasks}`)
  expect(inSlice(["claude"], "sessions", false)).toEqual(["claude"])
})

test("開発の常駐は、matomezu.slice の外の自分の scope で、メモリの上限を付けて起こす", () => {
  const c = residentScope(["serve"], true)
  expect(c).toContain(`--slice=${RESIDENT_SLICE}`)
  expect(c.some(w => w.startsWith("MemoryMax="))).toBe(true)
  expect(c.at(-1)).toBe("serve")
  expect(residentScope(["serve"], false)).toEqual(["serve"])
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
  expect(adoptPlan(procs, ours)).toMatchObject([{ unit: "matomezu-session-11.scope", pids: [11, 12, 13] }])
})

test("codex は包む matomezu run を頭にして移し、常駐の matomezu serve は拾わない", () => {
  const procs = [
    proc(20, 1, ["/home/u/.local/bin/matomezu", "run", "codex"]),
    proc(21, 20, ["/home/u/.local/bin/codex"]),
    proc(30, 1, ["/repo/.dev-home/matomezu", "serve"]),
  ]
  expect(adoptPlan(procs, ours)).toMatchObject([{ unit: "matomezu-session-20.scope", pids: [20, 21] }])
})

test("端末で動くほかの AI も拾い、名前の似た別のプログラムは拾わない", () => {
  const heads = [
    "/home/u/.opencode/bin/opencode",
    "/home/u/.local/bin/agy",
    "/home/u/.local/bin/grok",
    "/home/u/.local/bin/muse-bin-1.5.5-R11585.1",
  ]
  const others = ["/usr/bin/agent", "opencode-helper", "bash"]
  const procs = [...heads, ...others].map((bin, i) => proc(50 + i, 1, [bin]))
  expect(adoptPlan(procs, ours).map(m => m.pids)).toEqual(heads.map((_, i) => [50 + i]))
})

test("agent の名前で起こした grok は実行ファイルで見分け、ほかの製品の agent は拾わない", () => {
  const procs = [
    proc(60, 1, ["agent"], { exe: "/home/u/.grok/downloads/agent-host-2.0.31-linux-x86_64 (deleted)" }),
    proc(61, 1, ["agent"], { exe: "/home/u/.local/share/cursor-agent/versions/1/node" }),
  ]
  expect(adoptPlan(procs, ours).map(m => m.pids)).toEqual([[60]])
})

test("opencode の裏のサーバーは、起こした画面と一緒に移し、worktree の外の画面が起こした物は移さない", () => {
  const serve = ["/home/u/.opencode/bin/opencode", "serve", "--service"]
  const procs = [
    proc(70, 1, ["opencode"]),
    proc(71, 70, serve, { cwd: "/home/u" }),
    proc(72, 71, ["bash"]),
    proc(80, 1, ["opencode"], { cwd: "/other/project" }),
    proc(81, 80, serve, { cwd: "/home/u" }),
  ]
  expect(adoptPlan(procs, ours)).toMatchObject([{ unit: "matomezu-session-70.scope", pids: [70, 71, 72] }])
})

test("すでに matomezu.slice の下にいる物と、ほかのリポジトリの物は移さない", () => {
  const procs = [
    proc(40, 1, ["claude"], { cgroup: `/user.slice/${ALL.slice}/${SLICES.sessions.slice}/run-1.scope` }),
    proc(41, 1, ["claude"], { cwd: "/other/project" }),
  ]
  expect(adoptPlan(procs, ours)).toEqual([])
})

test("移す呼び出しは、選んだ枠の下に、上限で止められたプロセスだけを止める scope を、上限（メモリはバイト）を付けて作る", () => {
  const move = { unit: "matomezu-session-11.scope", slice: SLICES.sessions.slice, pids: [11, 12] }
  const call = adoptCall({ ...move, limit: { gb: 1, tasks: 50 } })
  expect(call.slice(0, 2)).toEqual(["busctl", "--user"])
  expect(call.join(" ")).toContain(
    `matomezu-session-11.scope fail 6 PIDs au 2 11 12 Slice s ${SLICES.sessions.slice} OOMPolicy s continue MemoryMax t 1073741824 MemorySwapMax t 0 TasksMax t 50 0`,
  )
  expect(adoptCall({ ...move, limit: { gb: 1 } }).join(" ")).toContain(" fail 5 PIDs ")
})

const session = (unit: string) => `/user.slice/${ALL.slice}/${SLICES.sessions.slice}/${unit}`

test("main の開発の常駐がセッションの scope にいれば外へ出し、すでに外にいる物と、ほかの保管庫の常駐は動かさない", () => {
  const homes = new Map([
    [50, "/main/.dev-home"],
    [52, "/main/.dev-home"],
    [53, "/integration/.dev-home"],
  ])
  const procs = [
    proc(50, 1, ["matomezu", "serve"], { cgroup: session("a.scope") }),
    proc(51, 1, ["claude"], { cgroup: session("a.scope") }),
    proc(52, 1, ["matomezu", "serve"]),
    proc(53, 1, ["matomezu", "serve"], { cgroup: session("a.scope") }),
  ]
  expect(residentPlan(procs, "/main/.dev-home", p => homes.get(p.pid))).toMatchObject([
    { unit: "matomezu-resident-50.scope", slice: RESIDENT_SLICE, pids: [50] },
  ])
})

test("上限を付けるのは、セッションの枠の下の、上限の無い scope だけ", () => {
  const max = new Map([
    [session("a.scope"), "max"],
    [session("b.scope"), "6442450944"],
  ])
  const tests = `/user.slice/${ALL.slice}/${SLICES.tests.slice}/c.scope`
  const cgroups = [session("a.scope"), session("a.scope/inner"), session("b.scope"), tests, OUT]
  expect(unlimitedSessions(cgroups, c => max.get(c) ?? "max")).toEqual(["a.scope"])
})

test("常駐の保管庫は、相対の MATOMEZU_HOME を常駐の作業フォルダから絶対パスにする", async () => {
  const child = Bun.spawn(["sleep", "20"], { cwd: "/tmp", env: { ...process.env, MATOMEZU_HOME: ".dev-home" } })
  try {
    await Bun.sleep(100)
    if (process.platform === "linux") expect(residentOf(child.pid)?.home).toBe("/tmp/.dev-home")
  } finally {
    child.kill()
  }
})
