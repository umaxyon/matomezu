// 選んだ字の上を押したら、選びを外す。引いても字の HTML のドラッグを始めず、押した所から字を選び直す（入力Form の中は除く）。
// 修飾キーを押した押し（Shift の選び足し・macOS の Ctrl＋クリックの右クリックのメニュー）では外さない
import { editableOf } from "./editable"

type Press = Pick<
  MouseEvent,
  "button" | "shiftKey" | "ctrlKey" | "metaKey" | "altKey" | "clientX" | "clientY" | "target"
>

export function stopTextDrag(e: Press): void {
  if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return
  const target = e.target as Node | null
  if (!target || typeof target.nodeType !== "number") return
  const el = target.nodeType === 1 ? (target as Element) : target.parentElement
  if (editableOf(el)) return
  const selection = target.ownerDocument?.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
  for (const r of selection.getRangeAt(0).getClientRects())
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
      selection.removeAllRanges()
      return
    }
}
