// 文書のミニマップの絵: 描いた文書の中の、字や絵を持つブロック（段落・見出し・項目・整形済みの文・表・画像など）の箱を四角にする。
// 紙を置かずスクロールする所で描くプレゼンテーションのビューが、描いた文書を測って useDrawnMinimap で置く
import type { MinimapMark } from "./marks"

const BLOCKS = "p,h1,h2,h3,h4,h5,h6,li,dt,dd,pre,blockquote,table,img,svg,video,canvas,hr,figure"

// 要素 root の中のブロックの四角。座標は origin（中身の左上の要素）の左上から、倍率 scale を割り戻した px（倍率を当てる前の中身の座標）。
// ほかのブロックの中のブロックは、外のブロックだけを描く。大きさの無い物は描かない
export function blockMinimapMarks(root: Element, origin: Element, scale: number): MinimapMark[] {
  const o = origin.getBoundingClientRect()
  const marks: MinimapMark[] = []
  for (const el of Array.from(root.querySelectorAll(BLOCKS))) {
    if (el.parentElement?.closest(BLOCKS)) continue
    const r = el.getBoundingClientRect()
    if (r.width <= 0 || r.height <= 0) continue
    marks.push({
      kind: "rect",
      x: (r.left - o.left) / scale,
      y: (r.top - o.top) / scale,
      w: r.width / scale,
      h: r.height / scale,
    })
  }
  return marks
}
