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

async function waitFor(what: string, socket: string, ok: (screen: string) => boolean): Promise<void> {
  const from = performance.now()
  let screen = ""
  while (performance.now() - from < LIMIT) {
    try {
      screen = screenOf(socket)
      if (ok(screen)) return
    } catch {
      // 画面がまだ開いていない
    }
    await Bun.sleep(200)
  }
  throw new Error(`画面で ${LIMIT / 1000} 秒のうちに起きなかった: ${what}。画面:\n${screen.trimEnd()}`)
}

export const shows = (socket: string, text: string) => waitFor(`「${text}」が出る`, socket, s => s.includes(text))

// 画面が落ち着いて ready になってから打ち、打った文が入力欄に出たのを見てから送る
export async function typeIn(socket: string, text: string, ready: (screen: string) => boolean = () => true): Promise<void> {
  let last = ""
  let since = performance.now()
  await waitFor("画面が落ち着く", socket, s => {
    if (s !== last) {
      last = s
      since = performance.now()
    }
    return s.trim() !== "" && ready(s) && performance.now() - since > 1_500
  })
  tmux(socket, "send-keys", "-l", text)
  await waitFor(`打った「${text}」が入力欄に出る`, socket, s => count(s, text) > count(last, text))
  tmux(socket, "send-keys", "Enter")
}
