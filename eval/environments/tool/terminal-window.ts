// 端末の画面を裏で開き、人の代わりに打って読む。打つのも読むのも画面を通すので、画面が動くかも確かめになる。
// Linux は tmux（人も同じ画面を開ける）、tmux の無い OS は tool/pty.ts の中に開く。画面は、at のファイル（tmux のソケットか、pty.ts の口）で見分ける
import { spawnSync } from "node:child_process"
import { existsSync, lstatSync, readFileSync } from "node:fs"
import { join } from "node:path"

export type Back = "tmux" | "pty"
export const back = (): Back => (process.env.EVAL_SCREEN === "pty" || process.platform !== "linux" ? "pty" : "tmux")

const tmux = (at: string, ...args: string[]): string => {
  const r = spawnSync("tmux", ["-u", "-S", at, ...args], { encoding: "utf8", timeout: 10_000 })
  if (r.status !== 0) throw new Error(`tmux ${args[0]}: ${(r.stderr || String(r.error ?? r.status)).trim()}`)
  return r.stdout
}
// 打つ字（無ければ読むだけ）を渡し、今の画面を受け取る
const pty = async (at: string, typed?: string): Promise<string> => {
  if (!existsSync(at)) throw new Error("画面が開いていない")
  const [port, key = ""] = readFileSync(at, "utf8").split(" ")
  const init = typed === undefined ? {} : { method: "POST", body: typed }
  const res = await Promise.race([Bun.fetch(`http://127.0.0.1:${port}/`, { ...init, headers: { Authorization: key } }), Bun.sleep(10_000)])
  if (!res?.ok) throw new Error(`pty: ${res?.status ?? "返事が無い"}`)
  return res.text()
}

// cmd を画面の中で開き、閉じるまで待つコマンド
export const inWindow = (at: string, work: string, cmd: string[], on = back()): string[] =>
  on === "pty"
    ? [process.execPath, join(import.meta.dir, "pty.ts"), at, work, ...cmd]
    : [
        "/bin/sh",
        "-c",
        'at="$1"; work="$2"; shift 2; tmux -u -S "$at" new-session -d -x 140 -y 40 -c "$work" "$@" && while tmux -S "$at" has-session 2>/dev/null; do sleep 0.5; done',
        "sh",
        at,
        work,
        ...cmd,
      ]
// 人が画面を開く手引き
export const howToOpen = (at: string): string =>
  back() === "tmux" ? `画面を開くコマンド: tmux -S ${at} attach` : "この OS では、人は画面を開けない（--auto だけ）"

const overPty = (at: string): boolean => (existsSync(at) ? lstatSync(at).isFile() : back() === "pty")
export const screenOf = async (at: string): Promise<string> => (overPty(at) ? pty(at) : tmux(at, "capture-pane", "-p"))

const SENT = { Enter: "\r", Down: "\x1b[B", Escape: "\x1b" }
const type = async (at: string, text: string) => {
  if (!overPty(at)) return tmux(at, "send-keys", "-l", text)
  // 人が打つ速さに近づける。まとめて渡すと、貼り付けと見る製品がある
  for (const c of text) {
    await pty(at, c)
    await Bun.sleep(30)
  }
}
const press = async (at: string, key: keyof typeof SENT) => (overPty(at) ? pty(at, SENT[key]) : tmux(at, "send-keys", key))

const LIMIT = 60_000
const count = (screen: string, text: string) => screen.split(text).length - 1

async function waitFor(what: string, at: string, ok: (screen: string) => boolean | Promise<boolean>): Promise<void> {
  const from = performance.now()
  let screen = ""
  while (performance.now() - from < LIMIT) {
    try {
      screen = await screenOf(at)
    } catch {
      screen = "" // 画面がまだ開いていない
    }
    if (screen !== "" && (await ok(screen))) return
    await Bun.sleep(200)
  }
  throw new Error(`画面で ${LIMIT / 1000} 秒のうちに起きなかった: ${what}。画面:\n${screen.trimEnd()}`)
}

export const shows = (at: string, text: string) => waitFor(`「${text}」が出る`, at, s => s.includes(text))

// 名前を知っている問い: 画面に出たら、label の選択肢を選ぶ（key があれば、そのキーを打つ）
export interface Known {
  asks: string
  label?: string
  key?: string // 選択肢まで動かさずに、このキーで選ぶ
}

// 選んでいる行（› か ❯ か ⟩ が付く）が label になるまで下へ動かして、決める
async function choose(at: string, label: string): Promise<void> {
  const chosen = async () => (await screenOf(at)).split("\n").some(l => /^\s*[›❯⟩]/.test(l) && l.includes(label))
  for (let i = 0; i < 6; i++) {
    if (await chosen()) {
      await press(at, "Enter")
      return
    }
    await press(at, "Down")
    await Bun.sleep(300)
  }
  throw new Error(`「${label}」を選べない。画面:\n${(await screenOf(at)).trimEnd()}`)
}

// 問い asked が出るのを待って、答える
export async function answer(at: string, asked: Known): Promise<void> {
  await waitFor(`「${asked.asks}」の問いが出る`, at, s => s.includes(asked.asks))
  await Bun.sleep(1000)
  if (asked.key) await type(at, asked.key)
  else await choose(at, asked.label ?? "")
}
// 出ている問いを、答えずに閉じる
export const dismiss = async (at: string): Promise<void> => {
  await press(at, "Escape")
}

// ready（製品の、文を待っている画面か）が落ち着いてから打ち、打った文が出たのを見てから送る。知らない画面には打たない
export async function typeIn(at: string, text: string, ready: (screen: string) => boolean, known: Known[] = []): Promise<void> {
  let last = ""
  let since = performance.now()
  await waitFor("文を待つ画面になる", at, async s => {
    const asked = known.find(k => s.includes(k.asks))
    if (asked) {
      if (asked.key) {
        await type(at, asked.key)
        await Bun.sleep(1000) // 打ったあと、問いが画面から消えるまで
      } else await choose(at, asked.label ?? "")
      return false
    }
    if (s !== last) {
      last = s
      since = performance.now()
    }
    return ready(s) && performance.now() - since > 1_500
  })
  await type(at, text)
  await waitFor(`打った「${text}」が入力欄に出る`, at, s => count(s, text) > count(last, text))
  await Bun.sleep(500) // 続けて打つと、貼り付けの一部と見て、送らずに改行にする製品がある
  await press(at, "Enter")
}
