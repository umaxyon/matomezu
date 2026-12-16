// キーの受け口: 画面で押したキーを 1 か所で受け、store のキーバインドで引いてコマンドを行う（行ったらブラウザの動きを止める。
// クリップボードを使うコマンドは止めず、続くブラウザのクリップボードのイベントで ホストクライアントのクリップボードの受け口（host-client/clipboard.ts） が行う）。
// 日本語の変換中のキーは見ない。テキストFormの中では、Escape と 1 行のテキストFormの Enter だけを見る（ほかはテキストFormに任せる）。
// テキストFormの中のほかのキーは、テキストFormが自分で名乗った範囲（data-key-scope）と、その次に土台の範囲 text だけで引く（入力の補助を開くキーなど）。
// 焦点のあるボタン・リンクの Space と Enter は、それを押す動きに任せる。ただし、ボタン・リンクが自分で data-key-scope を名乗っていれば、その上の Enter は、
// その範囲だけで引く（行えたら押す動きを止める。引けなければ押す動きに任せる）。
// 押した所の要素から外側へたどり、data-key-scope で名乗った範囲（プラグインの範囲）を狭いものから渡す。
// キーを外へ渡さない要素（data-key-stop）の中では、そこまでの範囲だけを引く（ステージ・全体の範囲も引かない）
import { useEffect } from "react"
import type { CommandId } from "../core/catalog"
import { keyLabel, pressedKey, seenInText } from "../core/keys"
import { keyShownFor } from "../store/keys"
import { editableOf } from "./editable"
import { useInstance, useMatomezuState, useStoreActions } from "./store-context"

// Mac か（Mod を Cmd にし、キーの名前を記号で出す）
export const isMac = (): boolean => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)

// 文字を打つ入力Form（テキストForm・セレクトForm・contenteditable。チェックボックスなどは除く）なら、その要素と、1 行か複数行か
function textField(el: Element | null): { el: Element; lines: "line" | "multi" } | null {
  const field = editableOf(el)
  if (!field) return null
  if (field instanceof HTMLInputElement)
    return ["checkbox", "radio", "button", "submit"].includes(field.type) ? null : { el: field, lines: "line" }
  // contenteditable は、1 行と名乗っていれば（aria-multiline="false"）1 行
  return { el: field, lines: field.getAttribute("aria-multiline") === "false" ? "line" : "multi" }
}

// 押した所の要素から外側へ、名乗った範囲（狭いものから。続けて同じ範囲を名乗る要素は 1 つにまとめる）と、キーを外へ渡さない要素で止めたか
function scopesOf(el: Element | null): { scopes: string[]; stopped: boolean } {
  const scopes: string[] = []
  for (
    let e = el?.closest("[data-key-scope], [data-key-stop]");
    e;
    e = e.parentElement?.closest("[data-key-scope], [data-key-stop]")
  ) {
    const scope = e.getAttribute("data-key-scope") ?? ""
    if (scope !== "" && scope !== scopes[scopes.length - 1]) scopes.push(scope)
    if (e.hasAttribute("data-key-stop")) return { scopes, stopped: true }
  }
  return { scopes, stopped: false }
}

// 画面の根に 1 つ置く
export function KeyListener() {
  const { pressKey } = useStoreActions()
  useEffect(() => {
    const mac = isMac()
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      const key = pressedKey(e, mac)
      if (!key) return
      const target = e.target instanceof Element ? e.target : null
      const field = textField(target)
      if (field && !seenInText(key, field.lines)) {
        const own = field.el.getAttribute("data-key-scope")
        if (pressKey(key, own ? [own, "text"] : ["text"], "named") === true) e.preventDefault()
        return
      }
      // 焦点のあるボタン・リンクの Space と Enter は、それを押す動き（ブラウザ）に任せる。自分で範囲を名乗るボタン・リンクの Enter だけは、その範囲で引く
      const pressable =
        key === "Space" || key === "Enter" ? target?.closest("button, a[href], [role=button], summary") : null
      if (pressable) {
        const own = pressable.getAttribute("data-key-scope")
        if (key === "Enter" && own && pressKey(key, [own], "named") === true) e.preventDefault()
        return
      }
      // クリップボードを使うコマンドを待たせたら（KEY_WAITS）、止めずに、ブラウザにクリップボードのイベントを起こさせる（ホストクライアントのクリップボードの受け口（host-client/clipboard.ts） が行う）
      const { scopes, stopped } = scopesOf(target)
      const handled = pressKey(key, scopes, stopped ? "named" : "outward")
      // キーを外へ渡さない所では、未割り当ての Backspace で WebKit が前のページに戻るのも止める
      if (handled === true || (handled === false && stopped && key === "Backspace")) e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [pressKey])
  return null
}

// コマンドに効いているキーの、画面に出す名前（無ければ null。いくつもあれば勝つ順の最初）。自分のキーが無ければ keyLabelFrom のコマンドのキー
export function useKeyLabel(command: CommandId): string | null {
  const instance = useInstance()
  // 表はインスタンスが利用者の変更ごとに 1 つ持つ（使うコンポーネントごとに作らない。同じ変更の間は同じ表が返る）
  const table = useMatomezuState(() => instance.keys())
  const first = keyShownFor(table, instance.catalog.store.commands, command)
  return first ? keyLabel(first.binding.key, isMac()) : null
}
