// mod が watch から受けた知らせを会話に入れ、入ったかを常駐に返す（register.ts が使う。Claude Code に触る口は渡してもらう）。
// Claude Code の $.prompt.submit は、次のように答える（2.1.335 で測った）:
//   - 利用者が会話を中断してから次に話しかけるか、コマンド（/clear など）を打つまでは、知らせを捨てる（drop）。AI が動いている間に並んだ知らせも、中断すると捨てる
//   - AI が動いている間に並んだ知らせは、次のターンの 1 つの入力に改行でまとめ、最後の 1 つの submit だけが解ける。ほかは解けないので、ターンの入力の文で見る
// 捨てられた知らせは held（会話が動くまで渡せない）と返し、会話が次に動いたら failed を返す。常駐は、held の間は後ろの知らせも流さずに持ち、failed を受けると流し直す。
// 常駐が立て直されるか通り道が切れると、結果を返していない知らせは、新しい通り道でもう一度届く。会話にもう渡した物なら、二度は入れない

// Lent は、watch の 1 行の知らせ（line と id は、結果を返すときに添える。with は一緒に届いた続きの知らせの id）
export interface Lent {
  line: number
  id: string
  text: string
  with?: string[]
}

// RESULTS は、常駐に返す知らせの結果（matomezu の WakeAck の result）
export const RESULTS = ["delivered", "failed", "held"] as const
type Result = (typeof RESULTS)[number]

export interface Ports {
  // submit は、文を会話に入れる（入らなければ drop に訳が入る）
  submit: (text: string) => Promise<{ drop?: string }>
  // ack は、知らせの結果を常駐に返す（届いたか）
  ack: (lent: Lent, result: Result) => Promise<boolean>
  wait: (ms: number) => Promise<void>
}

// 結果が常駐に届かなかったときに、返し直すまでの間
const ACK_RETRY = 5_000
// 渡せたと返した知らせを覚えておく間（返した先の通り道が切れたところだと、常駐は受けず、同じ知らせがもう一度届く）
const DELIVERED_KEPT = 60_000

interface Sent {
  text: string
  // lent は、この文で受けた知らせ（もう一度届いた物も足す）
  lent: Lent[]
  state: "sent" | "dropped" | "delivered" | "failed"
  ports: Ports
}

export class Wakes {
  private sent: Sent[] = []
  // 結果は受けた順に 1 つずつ返す（常駐が流し直す順を守る）
  private acks: Promise<void> = Promise.resolve()

  // take は、知らせを会話に入れる
  take(lent: Lent, ports: Ports) {
    const again = this.sent.find(s => sameNotice(s, lent))
    if (again) {
      again.lent.push(lent)
      if (again.state === "delivered") this.answer(again, lent, "delivered")
      if (again.state === "dropped") this.answer(again, lent, "held")
      return
    }
    const s: Sent = { text: lent.text, lent: [lent], state: "sent", ports }
    this.sent.push(s)
    ports.submit(s.text).then(
      r => {
        if (r.drop === undefined) this.delivered(s)
        else this.dropped(s)
      },
      () => this.failed(s),
    )
  }

  // turnStarted は、会話のターンが入力 text で始まった: 入力に入った知らせは渡せた。捨てられていた知らせは、会話が動いたので返す
  turnStarted(text: string) {
    let rest = `\n${text}\n`
    for (const s of this.sent.filter(s => s.state === "sent")) {
      const at = rest.indexOf(`\n${s.text}\n`)
      if (at < 0) continue
      // 同じ文の知らせが 2 つ並んでいても、1 つの文は 1 つに数える
      rest = `${rest.slice(0, at)}\n${rest.slice(at + s.text.length + 2)}`
      this.delivered(s)
    }
    this.returnDropped()
  }

  // returnDropped は、捨てられていた知らせを、渡せなかったと返す
  returnDropped() {
    for (const s of this.sent.filter(s => s.state === "dropped")) this.failed(s)
  }

  private dropped(s: Sent) {
    if (s.state !== "sent") return
    s.state = "dropped"
    for (const lent of s.lent) this.answer(s, lent, "held")
  }

  private delivered(s: Sent) {
    if (s.state !== "sent") return
    s.state = "delivered"
    for (const lent of s.lent) this.answer(s, lent, "delivered")
    void s.ports.wait(DELIVERED_KEPT).then(() => this.forget(s))
  }

  private failed(s: Sent) {
    if (s.state === "delivered") return
    s.state = "failed"
    this.forget(s)
    for (const lent of s.lent) this.answer(s, lent, "failed")
  }

  private forget(s: Sent) {
    this.sent = this.sent.filter(x => x !== s)
  }

  private answer(s: Sent, lent: Lent, result: Result) {
    this.acks = this.acks.then(async () => {
      // 返す前に会話が動いたら、failed を返す番なので held は返さない（返し直しが failed を追い越すと、待ったままになる）
      if (result === "held" && s.state !== "dropped") return
      if (await s.ports.ack(lent, result).catch(() => false)) return
      void s.ports.wait(ACK_RETRY).then(() => this.answer(s, lent, result))
    })
  }
}

// sameNotice は、届いた知らせ lent が、会話に渡した s と同じ物か。一緒に届いた幾つかの知らせは、常駐が立て直されたあとは別々に届くので、続きの知らせの id とも照らす。
// 常駐は、立て直されると知らせの id を使い直すことがあるので、文も見る
function sameNotice(s: Sent, lent: Lent): boolean {
  return s.lent.some(l => l.id === lent.id || l.with?.includes(lent.id)) && `\n${s.text}\n`.includes(`\n${lent.text}\n`)
}

// readWake は、watch の 1 行を読み戻す。結果を返せる知らせ（{line, id, text, with}）か、番号の無い知らせ（--ack を知らない古い matomezu の、JSON の文字列）の文。読めない行は undefined
export function readWake(line: string): Lent | string | undefined {
  try {
    const got: unknown = JSON.parse(line)
    if (typeof got === "string") return got.trim() || undefined
    const { line: wakeLine, id, text, with: more } = got as Partial<Lent>
    if (typeof wakeLine !== "number" || typeof id !== "string" || typeof text !== "string" || !text.trim())
      return undefined
    return { line: wakeLine, id, text: text.trim(), ...(Array.isArray(more) ? { with: more } : {}) }
  } catch {
    return undefined
  }
}
