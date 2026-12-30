// 端末の画面に、人の代わりに打って読む道具
import { afterEach, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inTmux, screenOf, shows, typeIn } from "../../eval/environments/tool/tmux"

const hasTmux = spawnSync("tmux", ["-V"]).status === 0
const dir = mkdtempSync(join(tmpdir(), "tmux-test-"))
const socket = join(dir, "t")
afterEach(() => {
  spawnSync("tmux", ["-S", socket, "kill-server"])
  rmSync(dir, { recursive: true, force: true })
})

test.skipIf(!hasTmux)(
  "用意ができるまで待って日本語を打ち、画面が閉じたら開くコマンドも終わる",
  async () => {
    const program = `sleep 2; echo ready; read a; echo "got<$a>"; read b`
    const [cmd = "", ...args] = inTmux(socket, dir, `sh -c '${program}'`)
    const child = spawn(cmd, args, { stdio: "ignore" })
    const closed = new Promise<number | null>(done => child.on("close", done))
    await typeIn(socket, "参加して", s => s.includes("ready"))
    await shows(socket, "got<参加して>")
    expect(screenOf(socket).indexOf("ready")).toBeLessThan(screenOf(socket).indexOf("got<"))
    await typeIn(socket, "x", s => s.includes("got<"))
    expect(await closed).toBe(0)
  },
  30_000,
)
