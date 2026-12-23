import { expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { join } from "node:path"
import { capResult } from "../../scripts/mem-cap"
import { msysParents } from "../../scripts/win-job"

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
