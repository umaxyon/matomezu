import { expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { capResult } from "../../scripts/mem-cap"
import { kernel32, msysParents } from "../../scripts/win-job"

const onWindows = process.platform === "win32"
const MODULE = JSON.stringify(join(import.meta.dir, "../../scripts/win-job.ts"))
const capped = (body: string) => `import { capSelf } from ${MODULE}; capSelf(0.5); ${body}`
// 1GB まで少しずつ確保する。上限が効かなくても 1GB で終わる
const GROW = `const keep = []; for (let i = 0; i < 20; i++) { keep.push(new Uint8Array(50 * 1048576).fill(1)); await Bun.sleep(20) } console.log("grown")`

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 50 && alive(pid); i++) await Bun.sleep(100)
  return !alive(pid)
}

test("msys の ps の出力から、Windows の pid どうしの親子を読む。親が表に無い物は入れない", () => {
  const out = [
    "      PID    PPID    PGID     WINPID   TTY         UID    STIME COMMAND",
    "     1965       1    1965       6308  ?         197610 16:56:24 /usr/bin/bash",
    "S    1972    1965    1965      33040  pty0      197610 16:56:24 /usr/bin/bash",
  ].join("\n")
  expect([...msysParents(out)]).toEqual([[33040, 6308]])
})

test.skipIf(!onWindows)(
  "上限を超えて確保すると、ジョブごと止まる",
  () => {
    const r = spawnSync(process.execPath, ["-e", capped(GROW)], { encoding: "utf8" })
    expect(r.stdout).not.toContain("grown")
    expect(r.status).toBe(137)
    expect(capResult(`${r.stderr}`.replace("max=0.5GB", "max=1GB"))?.oom).toBe(1)
  },
  20_000,
)

test.skipIf(!onWindows)(
  "子が確保した分も合計に数え、子が超えても全部が止まる",
  () => {
    const child = `Bun.spawnSync([process.execPath, "-e", ${JSON.stringify(GROW)}], { stdout: "inherit" }); console.log("parent left")`
    const r = spawnSync(process.execPath, ["-e", capped(child)], { encoding: "utf8" })
    expect(r.stdout).toBe("")
    expect(r.status).toBe(137)
  },
  20_000,
)

// 起こした親だけを止めても、回り続ける物と、その子が残らない
test.skipIf(!onWindows)(
  "起こした親が終わると、回り続けていても子まで止まる",
  async () => {
    const loop = capped(
      `const c = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"]); console.log(process.pid + " " + c.pid); await Bun.sleep(1500); for (;;) {}`,
    )
    const launcher = spawn(process.execPath, [
      "-e",
      `Bun.spawn([process.execPath, "-e", ${JSON.stringify(loop)}], { stdout: "inherit", stderr: "ignore" }); setInterval(() => {}, 1000)`,
    ])
    const pids = await new Promise<number[]>(done =>
      launcher.stdout.once("data", d => done(String(d).trim().split(" ").map(Number))),
    )
    await Bun.sleep(2500)
    expect(pids.map(alive)).toEqual([true, true])
    launcher.kill()
    expect(await Promise.all(pids.map(gone))).toEqual([true, true])
  },
  20_000,
)

// 起動元 → 途中 → 流す物、の順に起こし、途中だけを先に終わらせる。途中のハンドルをここで持つので、終わったあとも開ける
test.skipIf(!onWindows)(
  "もう終わっている先祖は数えず、その上の親が終わると止まる",
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "win-job-"))
    const go = join(dir, "go")
    const waitGo = `const { existsSync } = require("node:fs"); while (!existsSync(${JSON.stringify(go)})) await Bun.sleep(50);`
    const runner = `${waitGo} const { capSelf } = await import(${MODULE}); capSelf(0.5); console.log("capped"); setInterval(() => {}, 1000)`
    const middle = `const c = require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(runner)}], { detached: true, stdio: ["ignore", "inherit", "ignore"] }); console.log(process.pid + " " + c.pid); process.stdin.once("data", () => process.exit(0))`
    const launcher = spawn(process.execPath, [
      "-e",
      `const m = Bun.spawn([process.execPath, "-e", ${JSON.stringify(middle)}], { stdin: "pipe", stdout: "inherit", stderr: "ignore" }); process.stdin.once("data", () => { m.stdin.write("x"); m.stdin.flush() }); setInterval(() => {}, 1000)`,
    ])
    const k = kernel32()
    let held = 0n
    let runnerPid = 0
    try {
      let out = ""
      launcher.stdout.on("data", d => {
        out += d
      })
      const until = async (done: () => boolean) => {
        for (let i = 0; i < 100 && !done(); i++) await Bun.sleep(50)
        expect(done()).toBe(true)
      }
      await until(() => /^\d+ \d+\s/.test(out))
      const [middlePid = 0, pid = 0] = out.trim().split(" ").map(Number)
      runnerPid = pid
      held = k.OpenProcess(0x100000, 0, middlePid)
      expect(held).not.toBe(0n)
      launcher.stdin.write("x")
      await until(() => k.WaitForSingleObject(held, 0) === 0)
      writeFileSync(go, "")
      await until(() => out.includes("capped"))
      await Bun.sleep(1500)
      expect(alive(runnerPid)).toBe(true)
      launcher.kill()
      expect(await gone(runnerPid)).toBe(true)
    } finally {
      launcher.kill()
      if (runnerPid && alive(runnerPid)) process.kill(runnerPid)
      if (held) k.CloseHandle(held)
      rmSync(dir, { recursive: true, force: true })
    }
  },
  30_000,
)
