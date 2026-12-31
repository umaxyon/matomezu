// 端末の画面に、人の代わりに打って読む道具
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { type ChildProcess, spawn, spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type Back, inWindow, screenOf, shows, typeIn } from "../../eval/environments/tool/terminal-window"

const has: Record<Back, boolean> = { tmux: spawnSync("tmux", ["-V"]).status === 0, pty: process.platform !== "win32" }

describe.each(["tmux", "pty"] as const)("%s", on => {
  let dir = ""
  let at = ""
  let child: ChildProcess | undefined
  const open = (program: string): Promise<number | null> => {
    const [cmd = "", ...args] = inWindow(at, dir, ["sh", "-c", program], on)
    const p = spawn(cmd, args, { stdio: "ignore" })
    child = p
    return new Promise(done => p.on("close", done))
  }
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "window-test-"))
    at = join(dir, "t")
  })
  afterEach(() => {
    if (on === "tmux") spawnSync("tmux", ["-S", at, "kill-server"])
    child?.kill()
    rmSync(dir, { recursive: true, force: true })
  })

  test.skipIf(!has[on])(
    "用意ができるまで待って日本語を打ち、画面が閉じたら開くコマンドも終わる",
    async () => {
      const closed = open(`sleep 2; echo ready; read a; echo "got<$a>"; read b`)
      await typeIn(at, "参加して", s => s.includes("ready"))
      await shows(at, "got<参加して>")
      const screen = await screenOf(at)
      expect(screen.indexOf("ready")).toBeLessThan(screen.indexOf("got<"))
      await typeIn(at, "x", s => s.includes("got<"))
      expect(await closed).toBe(0)
    },
    30_000,
  )

  test.skipIf(!has[on])(
    "名前を知っている問いは、その選択肢まで動かして選んでから打つ",
    async () => {
      // 下の矢印（3 字）が来るまで 1 行目を選んでいる問い
      open(
        `stty -icanon -echo; printf "Trust?\\n› No\\n  Yes\\n"; head -c 3 >/dev/null; clear; printf "Trust?\\n  No\\n› Yes\\n"; head -c 1 >/dev/null; clear; stty icanon echo; echo ready; read a; echo "got<$a>"; read b`,
      )
      await typeIn(at, "参加して", s => s.includes("ready"), [{ asks: "Trust?", label: "Yes" }])
      await shows(at, "got<参加して>")
    },
    30_000,
  )

  test.skipIf(!has[on])(
    "キーで答える問いは、そのキーを打ってから進む",
    async () => {
      open(
        `stty -icanon -echo; echo "Trust this? y/n"; k=$(head -c 1); clear; stty icanon echo; echo "ready $k"; read a; echo "got<$a>"; read b`,
      )
      await typeIn(at, "参加して", s => s.includes("ready y"), [{ asks: "Trust this?", key: "y" }])
      await shows(at, "got<参加して>")
    },
    30_000,
  )

  test.skipIf(!has[on])(
    "書き直された行は、今の字だけを読む",
    async () => {
      open(`printf 'loading\\r\\033[Kready'; read a`)
      await shows(at, "ready")
      expect(await screenOf(at)).not.toContain("loading")
    },
    30_000,
  )
})
