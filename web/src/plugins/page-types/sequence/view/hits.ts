// 押せる所: 並べたシーケンス図（layout.ts）の、名前の箱・矢印・補足・囲みの札・分岐の区切りの見出しの四角と、その字を書く所の四角（紙の座標）
import type { Rect } from "../../../../plugin-api"
import { SELF_H, type SequenceLayout, TAG_H } from "../layout"

export const TAG_W = 88 // 囲みの種類の札の、押せる幅
const LINE_ROOM = 10 // 矢印の両端で、縦の線を押せるように空ける長さ
const EDIT_MIN_W = 120

export interface Hit {
  id: string
  kind: "lifeline" | "step" | "section"
  rect: Rect // 押せる所
  text: Rect | null // 字を書く所（分岐は字を持たない）
  align: "center" | "left"
}

const wide = (r: Rect): Rect => (r.w >= EDIT_MIN_W ? r : { ...r, x: r.x + r.w / 2 - EDIT_MIN_W / 2, w: EDIT_MIN_W })

export function hitsOf(laid: SequenceLayout): Hit[] {
  const box = ({ x, y, w, h }: Rect): Rect => ({ x, y, w, h })
  return [
    ...laid.blocks.flatMap((b): Hit[] => {
      const heads = b.sections.map((s, i): Hit => {
        const skip = i === 0 ? TAG_W : 8
        const row = { x: s.x, y: s.y, w: s.w, h: Math.max(TAG_H, s.lines.length * 18 + 4) }
        const text = { x: s.x + skip, y: s.y + 2, w: s.w - skip - 8, h: row.h - 4 }
        const alt = b.kind === "alt"
        const rect = alt && i === 0 ? { ...row, x: s.x + TAG_W, w: s.w - TAG_W } : row
        return { id: s.id, kind: alt ? "section" : "step", rect, text, align: "left" }
      })
      const tag: Hit = {
        id: b.id,
        kind: "step",
        rect: { x: b.x, y: b.y, w: TAG_W, h: TAG_H },
        text: null,
        align: "left",
      }
      return b.kind === "alt" ? [tag, ...heads] : heads
    }),
    ...laid.arrows.map((a): Hit => {
      if (a.self) {
        const y = Math.min(a.y, a.text.y) - 4
        const right = a.text.x + Math.max(a.text.w, 24)
        const rect = { x: a.x1 + 4, y, w: right - a.x1 - 4, h: Math.max(a.y + SELF_H, a.text.y + a.text.h) + 4 - y }
        const text = a.text.w >= EDIT_MIN_W ? a.text : { ...a.text, w: EDIT_MIN_W }
        return { id: a.id, kind: "step", rect, text, align: "left" }
      }
      const x = Math.min(a.x1, a.x2) + LINE_ROOM
      const rect = { x, y: a.text.y - 2, w: Math.abs(a.x2 - a.x1) - LINE_ROOM * 2, h: a.y - a.text.y + 8 }
      return { id: a.id, kind: "step", rect, text: wide(a.text), align: "center" }
    }),
    ...laid.remarks.map(
      (r): Hit => ({ id: r.id, kind: "step", rect: box(r), text: { ...wide(box(r)) }, align: "center" }),
    ),
    ...laid.heads.map((h): Hit => ({ id: h.id, kind: "lifeline", rect: box(h), text: wide(box(h)), align: "center" })),
  ]
}

// 選んだ物の印を付ける四角（囲みは囲み全体、分岐の区切りはその区切り）
export const frameOf = (laid: SequenceLayout, hits: readonly Hit[], id: string): Rect | undefined =>
  laid.blocks.find(b => b.id === id) ??
  laid.blocks.flatMap(b => (b.kind === "alt" ? b.sections : [])).find(s => s.id === id) ??
  hits.find(h => h.id === id)?.rect
