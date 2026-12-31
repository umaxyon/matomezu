// 文字を書く・選ぶ入力Form（input・textarea・select と、書ける contenteditable）。書けないと明示した contenteditable="false" は含まない。
// この上の右クリックはブラウザのいつものメニューに任せ、右プレスメニューや物のメニューを出さない
const EDITABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])"

// 要素 el か、その祖先の入力Form（無ければ null）
export const editableOf = (el: Element | null): Element | null => el?.closest(EDITABLE) ?? null

// 要素 el か、その祖先が入力Formか
export const isEditable = (el: Element): boolean => editableOf(el) !== null

// 字を打たない input の種類
const PRESSED_INPUTS = "input:is([type=checkbox], [type=radio], [type=button], [type=submit])"

// 要素 el か、その祖先の、文字を打つ入力Form（editableOf から、チェックボックスなど押すだけの input を除く。無ければ null）。iframe の中の要素でも見分ける
export const textFieldOf = (el: Element | null): Element | null => {
  const field = editableOf(el)
  return field?.matches(PRESSED_INPUTS) ? null : field
}

// 要素 el か、その祖先の、Space と Enter で押すボタン・リンク（無ければ null）
export const pressableOf = (el: Element | null): Element | null =>
  el?.closest("button, a[href], [role=button], summary") ?? null

// 要素 el か、その祖先が、Space と Enter を自分で使う物（pressableOf と、押すだけの input）か
export const takesPress = (el: Element | null): boolean =>
  pressableOf(el) !== null || (el?.matches(PRESSED_INPUTS) ?? false)
