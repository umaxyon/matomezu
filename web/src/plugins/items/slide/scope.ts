// 描画シェイプを描く間のキーの範囲と、文字枠の書き換えのキーの範囲と、文字枠の文字の書き換えの名前
import { kit } from "./kit"

// slide のレイヤーの根が名乗り、押した所がこの中なら、ここのキーが紙のキーより先に効く
export const SLIDE_KEY_SCOPE = kit.defineKeyScope({ id: "slide", title: "Slide", commandsFrom: "stage" })

// While a curve is being drawn, the slide layer names this scope so Enter, Escape and undo act on the points
export const SLIDE_CURVE_KEY_SCOPE = kit.defineKeyScope({
  id: "curve",
  title: "Curve",
  commandsFrom: "stage",
})

// 文字枠の文字を書き換えるテキストForm が名乗る範囲（取り消しの Escape をここに置く）
export const SLIDE_TEXT_KEY_SCOPE = kit.defineKeyScope({
  id: "in-place",
  title: "Slide text editing in place",
  commandsFrom: "stage",
})

// 文字枠の文字の書き換え（ステージの editing）
export const TEXT_EDIT = kit.name("text-edit")

// 置いたばかりの文字枠の文字の書き換え（書き終えた変更は、置いた変更と画面の履歴の 1 段にまとめる）
export const ADDED_EDIT = kit.name("added-edit")

// 描画シェイプの右クリックのメニュー（引数は右クリックしたアイテムの id と、右クリックした所）
export const SLIDE_ITEM_CONTEXT = kit.name("item-context")

// slide の空き所の右クリックのメニュー（slide のレイヤーが操作を受ける間。引数は右クリックした所）
export const SLIDE_CONTEXT = kit.name("slide-context")
