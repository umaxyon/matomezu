// 内蔵ブラウザ（AI のプログラムが、会話の中に持つブラウザ）の窓が持つ、タブの鍵と、利用者が押した時の番号（決まりは internal/server/pane_tabs.go）。
// 常駐は、AI がツールを動かすたびに番号を替える。窓は、利用者がポインターで押した時の番号を頼みに添え、常駐は今の番号と同じ頼みだけを通す。
// キーだけでは番号を取り直さない（AI が焦点を置いたボタンを、利用者が知らずに Enter で押しても通らない）

import type { z } from "zod"
import type { PanePress, PaneSending } from "../store/options"
import type { PaneStateSchema } from "./server-schemas"

// 鍵と番号のヘッダと、渡し状の meta の name（internal/server/pane.go と同じ）
const KEY_HEADER = "Matomezu-Pane-Key"
export const PANE_INPUT_HEADER = "Matomezu-Pane-Input"
const GRANT_META = "matomezu-pane"
// 送れない時（AI がツールを動かしている間・鍵が無効）に押した印。常駐が番号として渡す事は無いので必ず断られ、押した人には断られたと知らせられる
const PRESSED_UNSENDABLE = "unsendable"
const STATE_KEY = "paneKey" // 鍵を置く、ブラウザの履歴の行の項目（読み直しても残り、ほかのタブには渡らない）

// タブの鍵の様子（常駐の知らせ pane）: 使えるか、今の番号、AI がツールを動かしているか、それが字を入れうる物か
type PaneState = z.infer<typeof PaneStateSchema>

export interface PaneTab {
  sending(): PaneSending // 今、利用者が押せば送れるか（様子をまだ知らない間は busy）
  headers(): Record<string, string> // 頼みに添えるヘッダ
  press(): PanePress // 利用者が最後に押した時の番号が、今も通るか
  input(): string // 利用者が最後に押した時の番号（まだ押していなければ ""。送れない時に押したなら PRESSED_UNSENDABLE）
  told(state: PaneState): void // 常駐が様子を知らせた
  state(): PaneState | undefined // 最後に知らされた様子（まだなら無し）
  watch(listener: () => void): () => void // 様子が変わったら呼ぶ。止める関数を返す
}

// 窓とのやり取り（テストでは差し替える）
export interface PaneWindow {
  grant(): string | undefined // meta の渡し状（meta が無ければ undefined）
  kept(): string | undefined // 履歴の行に置いた鍵
  keep(key: string): void
  clearCarried(): void // 前の文書がこのタブに残した物を消す
  newKey(): string
  register(grant: string, headers: Record<string, string>): Promise<boolean> // 渡し状と引き換えに、鍵を常駐に登録する
  onPress(listener: () => void): void // 利用者か AI がポインターで押したか、OS からファイルを落としたら、画面の部品より先に呼ぶ
  onKey(listener: () => void): void // ポインターを使わずに（キーや読み上げソフトで）操作したら呼ぶ
  onInput(listener: () => void): void // 何かが打ち込まれたら呼ぶ
  focused(): unknown // 今、焦点の在る部品
  blur(): void
}

// enterPane は、この窓が内蔵ブラウザの物なら、鍵を持ったタブを返す。ふつうの窓なら "usual"、鍵を持てなければ "no-key"（AI が開いたと分からないタブ）。
// 渡し状で開いた文書は、AI が前の文書に仕込んだかもしれない物を読む前に消す
export async function enterPane(win: PaneWindow = browserPaneWindow): Promise<PaneTab | "usual" | "no-key"> {
  const grant = win.grant()
  const kept = win.kept()
  if (grant) {
    win.clearCarried()
    const key = win.newKey()
    if (!(await win.register(grant, { [KEY_HEADER]: key }).catch(() => false))) return "no-key"
    win.keep(key)
    return paneTab(win, key)
  }
  if (kept !== undefined) return paneTab(win, kept)
  return grant === undefined ? "usual" : "no-key"
}

export function appPaneTab(key: string): PaneTab {
  return paneTab(browserPaneWindow, key)
}

function paneTab(win: PaneWindow, key: string): PaneTab {
  let now: PaneState | undefined
  let pressed = ""
  let focusBefore: unknown // 字を入れうるツールが始まった時に、焦点の在った部品
  let typed = false // 字を入れうるツールが動いている間に、何かが打ち込まれたか
  let undoing = false // 字を入れうるツールの終わりに、窓が自分で焦点を外している
  const listeners = new Set<() => void>()
  win.onPress(() => {
    pressed = (now?.live && !now.running && now.input) || PRESSED_UNSENDABLE
  })
  win.onKey(() => {
    pressed ||= PRESSED_UNSENDABLE
  })
  win.onInput(() => {
    typed = true
  })
  return {
    headers: () => ({ [KEY_HEADER]: key, [PANE_INPUT_HEADER]: pressed }),
    press: () => {
      if (undoing) return "undone"
      if (pressed === "") return "none"
      return now?.live && !now.running && pressed === now.input ? "taken" : "stale"
    },
    input: () => pressed,
    told: state => {
      if (state.types && !now?.types) {
        focusBefore = win.focused()
        typed = false
      }
      // AI が焦点を移したか打ち込んだなら、焦点を外す（打ちかけを、利用者が次に押した時の物として送らない）
      if (now?.types && !state.types && (typed || win.focused() !== focusBefore)) {
        undoing = true
        win.blur()
        undoing = false
      }
      now = state
      for (const told of listeners) told()
    },
    state: () => now,
    sending: () =>
      now === undefined ? "busy" : !now.live ? "lost" : now.types ? "typing" : now.running ? "busy" : "ready",
    watch: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

const historyState = (): Record<string, unknown> => {
  const state: unknown = window.history.state
  return typeof state === "object" && state !== null ? (state as Record<string, unknown>) : {}
}

const browserPaneWindow: PaneWindow = {
  grant: () => document.querySelector<HTMLMetaElement>(`meta[name="${GRANT_META}"]`)?.content,
  kept: () => {
    const key = historyState()[STATE_KEY]
    return typeof key === "string" ? key : undefined
  },
  keep: key => window.history.replaceState({ ...historyState(), [STATE_KEY]: key }, ""),
  clearCarried: () => sessionStorage.clear(),
  newKey: () => crypto.randomUUID(),
  register: async (grant, headers) => {
    const res = await fetch("api/pane/key", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ grant }),
    })
    return res.ok && ((await res.json()) as { ok?: unknown }).ok === true
  },
  // 文書の中のプログラムが作った知らせは、押した物と見ない
  // OS から落としたファイルには pointerdown が来ないので、drop も見る
  onPress: listener => {
    window.addEventListener("pointerdown", e => e.isTrusted && listener(), { capture: true })
    window.addEventListener("drop", e => e.isTrusted && e.dataTransfer?.types.includes("Files") && listener(), {
      capture: true,
    })
  },
  onKey: listener => {
    for (const name of ["keydown", "click"])
      window.addEventListener(name, e => e.isTrusted && listener(), { capture: true })
  },
  onInput: listener => window.addEventListener("input", listener, { capture: true }),
  focused: () => document.activeElement,
  blur: () => (document.activeElement as HTMLElement | null)?.blur?.(),
}
