import { expect, test } from "bun:test"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { placeDev } from "../../scripts/dev-resident"

test("Windows で本体をよけたあと、置けなければ元の名前に戻し、置ければよけた物を片付ける", () => {
  const home = mkdtempSync(join(tmpdir(), "dev-place-"))
  try {
    const exe = join(home, "matomezu.exe")
    const fresh = join(home, "fresh")
    writeFileSync(exe, "old")
    expect(() => placeDev(fresh, exe, true)).toThrow()
    expect(readFileSync(exe, "utf8")).toBe("old")
    writeFileSync(fresh, "built")
    const cleanup = placeDev(fresh, exe, true)
    expect(readFileSync(exe, "utf8")).toBe("built")
    cleanup()
    expect(readdirSync(home)).toEqual(["matomezu.exe"])
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

// 画面のテスト用の DOM が fetch を差し替えるので、開発スクリプトと同じ環境で動かす
test("立て直し中だけ先に立った常駐を止め、答えた子にだけ HEAD を結びつける", async () => {
  const home = mkdtempSync(join(tmpdir(), "dev-start-"))
  try {
    const check = Bun.spawn(
      [
        process.execPath,
        "-e",
        `
      import { startDev, runningHead, serverOf, writeHead } from "./scripts/dev-resident"
      import { writeFileSync, rmSync } from "node:fs"
      import assert from "node:assert/strict"
      const home = process.env.MATOMEZU_HOME
      const file = home + "/server.json"
      let stopped = 0
      const sleep = () => Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 5000)"])
      const rival = sleep()
      let pid = rival.pid
      const server = Bun.serve({
        hostname: "127.0.0.1", port: 0,
        fetch(req) {
          if (req.headers.get("Authorization") !== "Bearer " + pid) return new Response(null, { status: 401 })
          if (new URL(req.url).pathname === "/api/stop") {
            stopped++
            rmSync(file)
            rival.kill()
          }
          return Response.json({ pid })
        },
      })
      const publish = () => writeFileSync(file, JSON.stringify({ pid, token: String(pid), url: server.url.href }))
      const lost = () => Bun.spawn([process.execPath, "-e", "process.exit(1)"])
      let child
      try {
        publish()
        await assert.rejects(startDev(home, process.execPath, lost, false))
        assert.equal(stopped, 0)
        const up = await startDev(home, process.execPath, () => {
          if (!stopped) return lost()
          child = sleep()
          pid = child.pid
          publish()
          return child
        }, true)
        assert.equal(stopped, 1)
        assert.equal(up.pid, child.pid)
        writeFileSync(home + "/dev-head", "abc")
        assert.equal(await runningHead(home, up), "")
        writeHead(home, "abc", up)
        assert.equal(await runningHead(home, up), "abc")
        pid = process.pid
        publish()
        assert.equal(await runningHead(home, serverOf(home)), "")
        assert.equal(await runningHead(home, up), "")
      } finally {
        if (!stopped) rival.kill()
        child?.kill()
        server.stop(true)
      }
    `,
      ],
      { env: { ...process.env, MATOMEZU_HOME: home }, stderr: "inherit" },
    )
    expect(await check.exited).toBe(0)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
