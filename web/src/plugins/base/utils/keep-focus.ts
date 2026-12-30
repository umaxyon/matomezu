// 押しても焦点を移さず、紙へも渡さない要素に付ける属性（書いている入力Formから焦点が外れて書き終えないように、バーの板に付ける）
const keep = (e: { preventDefault(): void; stopPropagation(): void }) => {
  e.preventDefault()
  e.stopPropagation()
}
export const KEEP_FOCUS = { onPointerDown: keep, onMouseDown: keep }
