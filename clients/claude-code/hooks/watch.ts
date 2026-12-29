// 起こす知らせを受けるプログラム（matomezu claude-code watch --via mod）を、会話の間、動かし続ける（register.ts が使う。Claude Code に触る口は渡してもらう）。
// Claude Code は、終わった子のプログラムを起動し直さない（2.1.358 で確かめた）。終わったら間をおいて立て直し、続けて終わるたびに間を延ばして、諦めない。
// 終わりの値が 0 でも会話は動いているので、立て直すかは終わりの値では決めない。ただし、この会話は mod では起こさないと答えたとき（WATCH_UNNEEDED）は立て直さない

// 立て直すまで待つ間（続けて終わるたびに倍にする）と、立て直したあと動き続けたと見る長さ（clients/opencode/matomezu.ts と同じ）
const RESTART_FIRST = 1_000
export const RESTART_MAX = 60_000
export const WATCH_STEADY = 60_000

// この会話は mod の watch では起こさないと watch が答える終わりの値（clients/claude-code/program の ModUnneededExit と同じ。Go のテストが見張る）
const WATCH_UNNEEDED = 4

// 終わった訳のために持っておく、watch の標準エラーの末尾の字数（Go が落ちたときのスタックが収まる）
const STDERR_KEEP = 16_000

// Child は、動いている watch: 出した文の並びと、読み切ったあとに分かる終わり方（$.process.spawn の答えのうち、使う所）
export type Child = AsyncIterable<{ stream: "stdout" | "stderr"; text: string }> & {
  readonly result: Promise<{ code: number | null; signal: string | null }>
}

export interface WatchPorts {
  spawn: () => Child
  // line は、watch が標準出力に書いた 1 行を受ける
  line: (line: string) => void
  // wait は、待つ。会話が終わるなどで待てなければ例外（立て直すのをやめる）
  wait: (ms: number) => Promise<void>
  now: () => number
}

export class Watch {
  private startedAt: number | undefined
  private restartWait = 0
  private why = ""
  private told = new Set<string>()

  // run は、watch を起動し、終わるたびに立て直す。この会話では要らないか、待てなくなったら終える
  async run(ports: WatchPorts) {
    for (;;) {
      this.startedAt = ports.now()
      const why = await ended(ports)
      if (why === undefined) return
      if (this.steady(ports.now())) this.restartWait = 0
      this.startedAt = undefined
      // matomezu が AI に伝える文（wakesStoppedText）と同じに、1 行にする
      this.why = why.trim().split(/\s+/).join(" ")
      this.restartWait = this.restartWait === 0 ? RESTART_FIRST : Math.min(this.restartWait * 2, RESTART_MAX)
      if (this.restartWait === RESTART_FIRST) this.told.clear()
      try {
        await ports.wait(this.restartWait)
      } catch {
        return
      }
    }
  }

  // failed は、立て直す間が上限まで延びても時点 now に続いていないときに、会話 session に伝える訳（続いているか、もう伝わっていれば undefined）
  failed(session: string, now: number): string | undefined {
    if (this.restartWait < RESTART_MAX || this.steady(now) || this.told.has(session)) return undefined
    return this.why
  }

  // answered は、訳 why を渡したフックが AI に足す文 texts に、その訳があれば、会話 session に伝わったと覚える
  // （matomezu は、参加者が結ばれた会話でだけ伝える。伝えなかったら、次のターンでもう一度渡す）
  answered(session: string, why: string, texts: readonly string[]) {
    if (texts.some(text => text.includes(why))) this.told.add(session)
  }

  private steady(now: number) {
    return this.startedAt !== undefined && now - this.startedAt >= WATCH_STEADY
  }
}

// ended は、watch を 1 度起動し、終わるまで行を渡して、終わった訳を返す（起動できなかったときも。この会話では要らないと答えたら undefined）
async function ended(ports: WatchPorts): Promise<string | undefined> {
  let rest = ""
  let errors = ""
  try {
    const child = ports.spawn()
    for await (const piece of child) {
      if (piece.stream === "stderr") {
        errors = (errors + piece.text).slice(-STDERR_KEEP)
        continue
      }
      rest += piece.text
      for (let i = rest.indexOf("\n"); i >= 0; i = rest.indexOf("\n")) {
        const line = rest.slice(0, i).trim()
        rest = rest.slice(i + 1)
        ports.line(line)
      }
    }
    const { code, signal } = await child.result
    if (code === WATCH_UNNEEDED) return undefined
    const last = lastOutput(errors)
    return (signal ? `signal ${signal}` : `exit status ${code}`) + (last && `; last output: ${last}`)
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}

// lastOutput は、標準エラーの末尾 tail から、終わった訳になる 1 行を選ぶ（Go が落ちたときは、スタックの前の行。無ければ最後の行）
function lastOutput(tail: string): string {
  const lines = tail.split("\n").flatMap(line => line.trim() || [])
  const crash = lines.filter(line => /^(panic:|fatal error:|Exception 0x)/.test(line)).at(-1)
  return (crash ?? lines.at(-1) ?? "").slice(0, 200)
}
