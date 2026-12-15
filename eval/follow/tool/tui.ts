// 追従を比べる道具の端末: AI のプログラムを、専用の tmux（-L matomezu-follow-<回>）の中で本物の画面のまま動かす。
// 画面なしの起動では、フック・matomezu run・起こす知らせを通らないため
import type { Lab } from "./lab"

export interface Tui {
  send(text: string): Promise<void>
  key(...keys: string[]): void
  screen(): string
  stop(): void
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export function startTui(lab: Lab, name: string, cmd: string[]): Tui {
  const tmux = (...args: string[]) => Bun.spawnSync(["tmux", "-L", `matomezu-follow-${name}`, ...args], { env: lab.env })
  const made = tmux("-f", "/dev/null", "new-session", "-d", "-s", "ai", "-x", "160", "-y", "50", "-c", lab.work, ...cmd)
  if (made.exitCode !== 0) throw new Error(`tmux: ${made.stderr.toString()}`)
  tmux("set-option", "-g", "remain-on-exit", "on")
  return {
    async send(text) {
      tmux("send-keys", "-t", "ai", "-l", text)
      await sleep(800)
      tmux("send-keys", "-t", "ai", "Enter")
    },
    key: (...keys) => void tmux("send-keys", "-t", "ai", ...keys),
    screen: () => tmux("capture-pane", "-pt", "ai").stdout.toString(),
    stop: () => void tmux("kill-server"),
  }
}
