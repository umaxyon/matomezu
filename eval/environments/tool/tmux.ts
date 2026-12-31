// 端末の画面を tmux の中で開き、人の代わりに打って読む。打つのも読むのも画面を通すので、画面が動くかも確かめになる
import { spawnSync } from "node:child_process"

const tmux = (socket: string, ...args: string[]): string => {
  const r = spawnSync("tmux", ["-u", "-S", socket, ...args], { encoding: "utf8", timeout: 10_000 })
  if (r.status !== 0) throw new Error(`tmux ${args[0]}: ${(r.stderr || String(r.error ?? r.status)).trim()}`)
  return r.stdout
}

// 画面を開き、閉じるまで待つコマンド。cmd はシェルの 1 行
export const inTmux = (socket: string, work: string, cmd: string): string[] => [
  "/bin/sh",
  "-c",
  'tmux -u -S "$1" new-session -d -x 140 -y 40 -c "$2" "$3" && while tmux -S "$1" has-session 2>/dev/null; do sleep 0.5; done',
  "sh",
  socket,
  work,
  cmd,
]

export const screenOf = (socket: string): string => tmux(socket, "capture-pane", "-p")

const LIMIT = 60_000
const count = (screen: string, text: string) => screen.split(text).length - 1

async function waitFor(what: string, socket: string, ok: (screen: string) => boolean | Promise<boolean>): Promise<void> {
  const from = performance.now()
  let screen = ""
  while (performance.now() - from < LIMIT) {
    try {
      screen = screenOf(socket)
    } catch {
      screen = "" // 画面がまだ開いていない
    }
    if (screen !== "" && (await ok(screen))) return
    await Bun.sleep(200)
  }
  throw new Error(`画面で ${LIMIT / 1000} 秒のうちに起きなかった: ${what}。画面:\n${screen.trimEnd()}`)
}

export const shows = (socket: string, text: string) => waitFor(`「${text}」が出る`, socket, s => s.includes(text))

// 名前を知っている問い: 画面に出たら、label の選択肢を選ぶ（key があれば、そのキーを打つ）
export interface Known {
  asks: string
  label?: string
  key?: string // 選択肢まで動かさずに、このキーで選ぶ
}

// 選んでいる行（› か ❯ か ⟩ が付く）が label になるまで下へ動かして、決める
async function choose(socket: string, label: string): Promise<void> {
  const chosen = () => screenOf(socket).split("\n").some(l => /^\s*[›❯⟩]/.test(l) && l.includes(label))
  for (let i = 0; i < 6; i++) {
    if (chosen()) {
      tmux(socket, "send-keys", "Enter")
      return
    }
    tmux(socket, "send-keys", "Down")
    await Bun.sleep(300)
  }
  throw new Error(`「${label}」を選べない。画面:\n${screenOf(socket).trimEnd()}`)
}

// ready（製品の、文を待っている画面か）が落ち着いてから打ち、打った文が出たのを見てから送る。知らない画面には打たない
export async function typeIn(socket: string, text: string, ready: (screen: string) => boolean, known: Known[] = []): Promise<void> {
  let last = ""
  let since = performance.now()
  await waitFor("文を待つ画面になる", socket, async s => {
    const asked = known.find(k => s.includes(k.asks))
    if (asked) {
      if (asked.key) {
        tmux(socket, "send-keys", asked.key)
        await Bun.sleep(1000) // 打ったあと、問いが画面から消えるまで
      } else await choose(socket, asked.label ?? "")
      return false
    }
    if (s !== last) {
      last = s
      since = performance.now()
    }
    return ready(s) && performance.now() - since > 1_500
  })
  tmux(socket, "send-keys", "-l", text)
  await waitFor(`打った「${text}」が入力欄に出る`, socket, s => count(s, text) > count(last, text))
  await Bun.sleep(500) // 続けて打つと、貼り付けの一部と見て、送らずに改行にする製品がある
  tmux(socket, "send-keys", "Enter")
}
