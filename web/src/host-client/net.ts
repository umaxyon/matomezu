// ホストとブラウザとのやり取りの口（Net・Events。テストでは差し替える）と、ブラウザでの中身（browserNet）。
// 窓を離れるときに運ぶ物と離れる確かめも、ここが窓ごとに 1 つ持つ

import { keepCarried } from "./carried"
import type { PaneTab } from "./pane"

// 外とのやり取り（テストでは差し替える）
export interface Net {
  fetch(url: string, init?: RequestInit): Promise<Response>
  events(url: string): Events
  focused(): boolean // 窓がフォーカスされているか
  onFocus(listener: () => void): () => void // 窓がフォーカスされたら呼ぶ。止める関数を返す
  visible(): boolean // 窓が見えているか（裏のタブでないか）
  onVisible(listener: () => void): () => void // 窓が見えるようになったら呼ぶ。止める関数を返す
  importModule?(url: string): Promise<{ default?: unknown }> // ES モジュールを読む（会話の横の画面では読めない）
  addStyle(url: string): void // CSS を読む
  // 画面を読み直す。carry を渡すと、読み直したあとの窓の carried が 1 回だけそれを返す（そのタブの sessionStorage に置く）
  reload(carry?: string): void
  // 読み直す前の窓が reload に渡した物（無ければ undefined）。窓の中では何度読んでも同じ物を返す（常駐につながるまで読み直す間も運んだ物を失わない）
  carried(): string | undefined
  // 利用者が窓を離れる（ブラウザで読み直す・ほかのページへ移る）ときに carry を呼び、返した物を reload に渡した物と同じに運ぶ（undefined なら運ばない）。
  // 呼ぶのは最後に渡した carry だけ
  onLeave(carry: () => string | undefined): void
  // 利用者が窓を離れる（閉じる・読み直す・ほかのページへ移る）前に ask を呼び、true ならブラウザの離れる確かめを出す。呼ぶのは最後に渡した ask だけ
  onBeforeLeave(ask: () => boolean): void
  later(run: () => void, ms: number): () => void // ms 後に run を呼ぶ。取り消す関数を返す
  newKey(): string // アクションの一意の番号
  now(): number // 壁時計の時刻（ミリ秒。スリープの間も進む）
  onDataReady?(): void // 再表示のための最新の状態を読み終えた
  pane?: PaneTab // 内蔵ブラウザの窓の、タブの鍵（ふつうの窓には無い）。fetch は、頼みに鍵と、利用者が押した時の番号を添える
}
export interface Events {
  on(name: string, listener: (data: string) => void): void
  onError(listener: () => void): void
  close(): void
}

// 読み直しをまたいで運ぶ物（Carried）の、sessionStorage の鍵
const CARRY_KEY = "matomezu:carried"

// この窓に、読み直す前の窓が運んだ物（まだ読んでいなければ null）
let carriedHere: string | undefined | null = null
// 窓を離れるときに運ぶ物を返す関数（最後に作ったホストクライアントの物。つながるまで作り直した、使わないホストクライアントの物は呼ばない）
let leaveCarry: (() => string | undefined) | null = null
let leaveAsk: (() => boolean) | null = null // 窓を離れる前に、離れる確かめを出すか

export const browserNet: Net = {
  fetch: (url, init) => {
    const pane = browserNet.pane
    if (!pane) return fetch(url, init)
    const headers = new Headers(init?.headers)
    for (const [name, value] of Object.entries(pane.headers())) if (!headers.has(name)) headers.set(name, value)
    return fetch(url, { ...init, headers })
  },
  events: url => {
    const source = new EventSource(url)
    return {
      on: (name, listener) => source.addEventListener(name, e => listener((e as MessageEvent<string>).data)),
      onError: listener => {
        source.onerror = listener
      },
      close: () => source.close(),
    }
  },
  focused: () => document.hasFocus(),
  onFocus: listener => {
    window.addEventListener("focus", listener)
    return () => window.removeEventListener("focus", listener)
  },
  visible: () => document.visibilityState !== "hidden",
  onVisible: listener => {
    const changed = () => document.visibilityState !== "hidden" && listener()
    document.addEventListener("visibilitychange", changed)
    return () => document.removeEventListener("visibilitychange", changed)
  },
  importModule: url => import(new URL(url, document.baseURI).href),
  addStyle: url => {
    const link = document.createElement("link")
    link.rel = "stylesheet"
    link.href = url
    document.head.append(link)
  },
  reload: carry => {
    if (carry !== undefined) keepCarried(carry, v => sessionStorage.setItem(CARRY_KEY, v))
    window.location.reload()
  },
  onLeave: carry => {
    if (!leaveCarry) {
      window.addEventListener("pagehide", () => {
        const kept = leaveCarry?.()
        if (kept !== undefined) keepCarried(kept, v => sessionStorage.setItem(CARRY_KEY, v))
      })
      // 戻る・進むで離れる前の窓がそのまま戻ったら、運ぶはずだった物は要らない
      window.addEventListener("pageshow", e => {
        if (e.persisted) sessionStorage.removeItem(CARRY_KEY)
      })
    }
    leaveCarry = carry
  },
  onBeforeLeave: ask => {
    if (!leaveAsk)
      window.addEventListener("beforeunload", e => {
        if (leaveAsk?.()) e.preventDefault()
      })
    leaveAsk = ask
  },
  carried: () => {
    if (carriedHere === null) {
      carriedHere = sessionStorage.getItem(CARRY_KEY) ?? undefined
      sessionStorage.removeItem(CARRY_KEY)
    }
    return carriedHere
  },
  later: (run, ms) => {
    const timer = setTimeout(run, ms)
    return () => clearTimeout(timer)
  },
  newKey: () => crypto.randomUUID(),
  now: () => Date.now(),
}

// 常駐につながる前に止めた窓（開き方の案内・起動エラーの画面）を読み直す。運ぶ物は無い
export const reloadStoppedWindow = (): void => browserNet.reload()
