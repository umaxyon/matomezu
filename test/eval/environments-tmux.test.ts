// 端末の画面に、人の代わりに打って読む道具
import { afterEach, beforeEach, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inTmux, screenOf, shows, typeIn } from "../../eval/environments/tool/tmux"

const hasTmux = spawnSync("tmux", ["-V"]).status === 0
let dir = ""
let socket = ""
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "tmux-test-"))
  socket = join(dir, "t")
})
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

test.skipIf(!hasTmux)(
  "名前を知っている問いは、その選択肢まで動かして選んでから打つ",
  async () => {
    // 下の矢印（3 字）が来るまで 1 行目を選んでいる問い
    const program = `stty -icanon -echo; printf "Trust?\\n› No\\n  Yes\\n"; head -c 3 >/dev/null; clear; printf "Trust?\\n  No\\n› Yes\\n"; head -c 1 >/dev/null; clear; stty icanon echo; echo ready; read a; echo "got<$a>"; read b`
    const [cmd = "", ...args] = inTmux(socket, dir, `sh -c '${program}'`)
    spawn(cmd, args, { stdio: "ignore" })
    await typeIn(socket, "参加して", s => s.includes("ready"), [{ asks: "Trust?", label: "Yes" }])
    await shows(socket, "got<参加して>")
  },
  30_000,
)

test.skipIf(!hasTmux)(
  "キーで答える問いは、そのキーを打ってから進む",
  async () => {
    const program = `stty -icanon -echo; echo "Trust this? y/n"; k=$(head -c 1); clear; stty icanon echo; echo "ready $k"; read a; echo "got<$a>"; read b`
    const [cmd = "", ...args] = inTmux(socket, dir, `sh -c '${program}'`)
    spawn(cmd, args, { stdio: "ignore" })
    await typeIn(socket, "参加して", s => s.includes("ready y"), [{ asks: "Trust this?", key: "y" }])
    await shows(socket, "got<参加して>")
  },
  30_000,
)
