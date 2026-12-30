// ホストに送る物の列: まだ確かめられていない自分のアクションバルク（1 つずつ順に送り、届かなければ送り直す）と、
// 送れるまで溜めておく AI 編集チケットの出来事とログの行。

import type { MessageKey } from "../core/catalog"
import { TIMED_OUT, TIMED_OUT_TEXT } from "../core/perform-refusals"
import type { MatomezuInstance } from "../store/instance"
import type { AIEditTicketOutcome, DoneBulk, HostAnswer } from "../store/state"
import type { UnconfirmedBulk } from "./carried"
import type { Net } from "./net"
import { PANE_INPUT_HEADER } from "./pane"

export const RETRY_MS = 2000 // 届かなかったアクションを送り直す・読めなかった状態を読み直す・名乗れなかった物を名乗り直すまで
const LEAVE_GRACE_MS = 1000 // 窓を離れるときに送るのは、知らせのつながりが切れてからこれより経っていないときだけ
// 窓を離れるときに一度に送れる本文のバイト数。ブラウザは、窓が閉じても届くように送る本文を、飛んでいる物を合わせて 64KiB までに限る
const LEAVE_MAX_BYTES = 60_000
const MAX_TRIES = 3 // 常駐が 5xx を返したアクションを送る回数（超えたら外す）
const MAX_LOG_LINES = 50 // 常駐に送れずに溜めておく、ログの行の数（超えたら古い方を捨てる。常駐が一度に受ける行の数と同じ）

// まだ確かめられていない自分のアクションバルク。sentTo は送り届けたつながりの番号（まだなら 0）、tries は常駐が 5xx を返した回数
interface Pending {
  seq: number
  key: string
  done: DoneBulk
  sentTo: number
  tries: number
  input?: string // 内蔵ブラウザの窓で、利用者が押した時の番号（遅れて送っても、送る時の番号にしない。"" なら、利用者が押した物でない）
  answer: (a: HostAnswer) => void // 常駐の答えを observe に返す
  answered: boolean // 常駐が断ったら、呼び手が答えを受けて知らせる（observe の answered。でなければ、この列がトーストで知らせる）
}

export interface SendQueueDeps {
  net: Net
  client: () => string // 常駐が振った窓の id（まだなら ""）
  online: () => boolean // 知らせにつながっているか
  onlineWithin: (ms: number) => boolean // 知らせにつながっているか、切れてから ms より経っていないか
  link: () => number // 今のつながりの番号
  instance: () => MatomezuInstance | null
  show: () => void // 確かめた状態の上に、まだ確かめられていないアクションを出す
  visitor: () => boolean // ビジターの窓か（常駐の、利用者の窓だけの口〈AI 編集チケット・ログ〉には送らない）
  formStale: () => boolean // データの形が違う常駐につながったか（読み込み直すまで、AI 編集チケットを変える知らせを送らない）
}

export type SendQueue = ReturnType<typeof createSendQueue>

export function createSendQueue(deps: SendQueueDeps) {
  const { net, client, online, onlineWithin, link, instance, show, visitor, formStale } = deps
  let pending: Pending[] = []
  let sending = false // 送っている途中か（1 つずつ順に送る）
  // 送り直しの待ち: 待っているアクションバルク・それを送ったつながりの番号・取り消す関数
  let retry: { of: Pending; via: number; cancel: () => void } | null = null
  let seq = 0
  let told = false // 保存できなかった物をトーストで知らせ、まだ確かめられていない物が残っている（残りが断られても、もう知らせない）
  let aiEditTickets: AIEditTicketOutcome[] = [] // 常駐にまだ送っていない、AI の変更を見た・見られる前に消えたこと
  // 溜めた物を 1 つずつ常駐に送る。送れなかった・常駐が 5xx を返したら戻して、次に送るときに送る（4xx なら捨てる。一度きりの出来事なので、送れないまま捨てない）
  const tellAIEditTickets = async () => {
    while (online() && client() && !visitor() && !formStale() && aiEditTickets.length > 0) {
      const [next, ...rest] = aiEditTickets as [AIEditTicketOutcome, ...AIEditTicketOutcome[]]
      aiEditTickets = rest
      const res = await net
        .fetch("api/ai-edit-tickets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(next),
        })
        .catch(() => null)
      if (!res || res.status >= 500) {
        aiEditTickets = [next, ...aiEditTickets]
        return
      }
    }
  }
  let logLines: { at: string; text: string }[] = [] // 常駐のログにまだ送っていない行
  // 溜めた行を常駐のログに送る。送れなかった・常駐が 5xx を返したら戻して、次に送るときに一緒に送る（4xx なら捨てる）
  const tellLog = () => {
    if (!online() || !client() || visitor() || logLines.length === 0) return
    const lines = logLines
    logLines = []
    const back = () => {
      logLines = [...lines, ...logLines].slice(-MAX_LOG_LINES)
    }
    void net
      .fetch("api/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: client(), lines }),
      })
      .then(res => res.status >= 500 && back(), back)
  }
  // 画面のコンソールに出し、常駐のログにも書き残す（Error は名前と文、ほかの物は型の名前で書く）
  const logLine = (text: string, ...more: unknown[]) => {
    console.warn(text, ...more)
    const words = more.map(m =>
      m instanceof Error ? `${m.name}: ${m.message}` : typeof m === "object" && m ? m.constructor.name : String(m),
    )
    logLines = [...logLines, { at: new Date().toISOString(), text: [text, ...words].join(" ") }].slice(-MAX_LOG_LINES)
    tellLog()
  }
  // 番号 mark.seq までの自分のアクションを確かめ終える。ack なら、その番号のアクションに常駐の答え said を返す（ほかは行えた）
  // 常駐が断った物は、呼び手が答えを受けないなら、画面から黙って消えないようにトーストで知らせる（ほかの窓や AI の変更と合わなかったときなど）
  const settle = (mark: { client?: string; seq?: number }, said?: HostAnswer) => {
    if (mark.client !== client() || mark.seq === undefined) return
    const upTo = mark.seq
    let refused: (HostAnswer & { ok: false }) | undefined
    for (const p of pending) {
      if (p.seq > upTo) continue
      const a = p.seq === upTo && said ? said : { ok: true as const }
      if (!a.ok && !p.answered) refused = a
      p.answer(a)
    }
    pending = pending.filter(p => p.seq > upTo)
    if (refused) tell(refused)
    if (pending.length === 0) told = false
  }
  // 保存できなかった物があったことをトーストで知らせる（常駐が断りの文言 message を添えたなら、その文言で。時間切れの断りなら、2 行目に原因を出す）。まだ確かめられていない物を確かめ終えるまでに続けて起きた分は、1 つにまとめる
  const tell = ({ message, kind }: { message?: string; kind?: string } = {}) => {
    if (told) return
    told = true
    // message は常駐の engine が、この窓と同じカタログで添えた鍵
    instance()?.actions.showToast({
      kind: "warn",
      message: (message ?? "An edit could not be saved") as MessageKey,
      ...(kind === TIMED_OUT ? { detail: { message: TIMED_OUT_TEXT } } : {}),
    })
  }
  // 送り直しても届かなかったアクションバルクを外し、トーストで知らせる
  const drop = (p: Pending, why: string) => {
    logLine(`actions ${p.done.map(d => d.action).join(", ")} are not saved:`, why)
    pending = pending.filter(q => q !== p)
    p.answer({ ok: false, reason: "not-saved" })
    show()
    // 内蔵ブラウザの窓が、まだ誰も押していないうちに自分で行った物は、常駐が通さない。利用者は何もしていないので知らせない
    if (p.input !== "") tell()
    if (pending.length === 0) told = false
  }
  // つながり via で送れなかったアクションバルク of を、しばらくして送り直す
  const later = (of: Pending, via: number) => {
    stopRetry()
    const cancel = net.later(() => {
      retry = null
      void pump()
    }, RETRY_MS)
    retry = { of, via, cancel }
  }
  const stopRetry = () => {
    retry?.cancel()
    retry = null
  }
  // 押した時の番号 input のヘッダ（内蔵ブラウザの窓でなければ無し）
  const inputHeader = (input: string | undefined): Record<string, string> =>
    input === undefined ? {} : { [PANE_INPUT_HEADER]: input }
  // アクションバルク p を窓 to として常駐に送る
  const perform = (p: Pending, to: string) =>
    net.fetch("api/perform", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...inputHeader(p.input) },
      body: JSON.stringify({ actions: p.done, client: to, seq: p.seq, key: p.key }),
    })
  // 窓を離れるときに送る本文と、まだ送り届けていないアクションバルクが全部入ったか。送った順に先頭から、LEAVE_MAX_BYTES に入る分だけ入れる
  // （入らない物を飛ばすと順番が変わるので、そこで止める。頼みに添える押した時の番号 input は 1 つなので、番号が違う物でも止める）。1 つも送れなければ body は無い
  const leaving = (): { body?: string; input?: string; all: boolean } => {
    const unsent = pending.filter(p => p.sentTo !== link())
    if (unsent.length === 0) return { all: true }
    if (!onlineWithin(LEAVE_GRACE_MS) || !client()) return { all: false }
    const bytes = (text: string) => new TextEncoder().encode(text).length
    const bodyOf = (bulks: string[]) => `{"client":${JSON.stringify(client())},"bulks":[${bulks.join(",")}]}`
    const fitting: string[] = []
    let size = bytes(bodyOf([]))
    for (const p of unsent) {
      const bulk = JSON.stringify({ actions: p.done, seq: p.seq, key: p.key })
      size += bytes(bulk) + (fitting.length > 0 ? 1 : 0) // 1 は区切りのコンマ
      if (size > LEAVE_MAX_BYTES || p.input !== unsent[0]?.input) break
      fitting.push(bulk)
    }
    return {
      ...(fitting.length > 0 ? { body: bodyOf(fitting), input: unsent[0]?.input } : {}),
      all: fitting.length === unsent.length,
    }
  }
  // まだ送り届けていないアクションを、今のつながりで 1 つずつ順に送る
  const pump = async () => {
    if (sending) return
    sending = true
    try {
      for (;;) {
        const next = pending.find(p => p.sentTo !== link())
        if (!online() || !next) return
        // 送り直しを待っている間は送らない（続けて編集すると、待たずに MAX_TRIES を使い切る）。つなぎ直したか、待っていた物を確かめ終わったなら、待たずに送る
        if (retry?.of === next && retry.via === link()) return
        stopRetry()
        const to = client()
        const via = link()
        const res = await perform(next, to).catch(() => null)
        if (!pending.includes(next)) continue // 送っている間に確かめ終わった
        // 送れなかった: つなぎ直したら送り直す（つながったままなら、しばらくして送り直す）
        if (!res) {
          later(next, via)
          return
        }
        if (res.ok) {
          next.sentTo = via // 送っている間につなぎ直したなら、前のつながりの答えは届かないので、新しいつながりで送り直す
          continue
        }
        next.tries += 1
        if (res.status < 500 || next.tries >= MAX_TRIES) {
          drop(next, `${res.status}`)
          continue
        }
        later(next, via)
        return
      }
    } finally {
      sending = false
    }
  }
  return {
    // まだ確かめられていないアクションバルク（送った順）
    bulks: (): DoneBulk[] => pending.map(p => p.done),
    // まだ確かめられていないアクションバルクの数
    count: () => pending.length,
    // 窓を閉じると失うアクションバルクがあるか: まだ確かめられていない物があって、切れてから LEAVE_GRACE_MS より経ったか、
    // まだ送り届けていない物が、離れるときに送る本文に全部は入らない
    losesOnLeave: () => pending.length > 0 && (!onlineWithin(LEAVE_GRACE_MS) || !leaving().all),
    // まだ確かめられていないアクションバルクと、その一意の番号（送った順。読み直しをまたいで運ぶ）
    unconfirmed: (): UnconfirmedBulk[] =>
      pending.map(({ key, done, input }) => ({ key, done, ...(input === undefined ? {} : { input }) })),
    // 読み直す前の窓が運んだアクションバルクを、同じ一意の番号で列に戻す（送るのは次の pump。答えを待つ物はいない）
    restore: (bulks: readonly UnconfirmedBulk[]) => {
      for (const { key, done, input } of bulks) {
        seq += 1
        pending.push({
          seq,
          key,
          done,
          sentTo: 0,
          tries: 0,
          answer: () => {},
          answered: false,
          input: net.pane && (input ?? ""),
        })
      }
    },
    // 窓が閉じても届くように（keepalive）、まだ送り届けていないアクションバルクを、送った順のまま 1 つの頼みにまとめて送る（答えは待たない。送れなくても何もしない）。
    // 分けて送ると、届く順番が決まらない。
    // 離れ始めた窓は、知らせのつながりがもう切れたと見ていることがあるので、切れてから LEAVE_GRACE_MS より経っていなければ送る
    // （長く切れていた窓は、つないでいた常駐が形の違う版に替わっているかもしれないので送らない）
    sendOnLeave: () => {
      const { body, input } = leaving()
      if (body === undefined) return
      void net
        .fetch("api/perform-bulks", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...inputHeader(input) },
          body,
          keepalive: true,
        })
        .catch(() => {})
    },
    // アクションバルク done を列に足して送る。常駐の答えを返す（answered は observe の answered）
    add: (done: DoneBulk, answered: boolean) =>
      new Promise<HostAnswer>(answer => {
        seq += 1
        pending.push({ seq, key: net.newKey(), done, sentTo: 0, tries: 0, answer, answered, input: net.pane?.input() })
        void pump()
      }),
    // まだ確かめられていないアクションバルクを送らずに捨て、その数を返す（データの形が違う常駐には送らない）
    discard: () => {
      const dropped = pending
      pending = []
      told = false
      stopRetry()
      for (const p of dropped) p.answer({ ok: false, reason: "not-saved" })
      return dropped.length
    },
    settle,
    pump,
    tellAIEditTickets,
    // AI の変更を見た・見られる前に消えたことを溜めて送る
    reportAIEditTicket: (change: AIEditTicketOutcome) => {
      aiEditTickets = [...aiEditTickets, change]
      void tellAIEditTickets()
    },
    tellLog,
    logLine,
  }
}
