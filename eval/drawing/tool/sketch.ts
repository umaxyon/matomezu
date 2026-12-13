// 描き方の指針を比べる道具の、描いた図の見取り図: 数え方が見る形の外枠・文字の在る所・線の通り道を SVG に描く（数え方を目で確かめる）
import type { Rect } from "../../../web/src/core/geom"
import type { ItemPage } from "../../../web/src/core/placed"
import { BUILTIN } from "../../../web/src/plugins"
import { drawnOf } from "../../../web/src/plugins/base/place/clashes"
import { assemble } from "../../../web/src/store/plugin"

const CATALOG = assemble(BUILTIN).catalog.core

const box = (r: Rect, style: string) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" ${style}/>`

// ページ page の見取り図（SVG の文字）。字は物の id の頭。clear なら下地を塗らない（ページの絵に重ねる）
export function sketch(page: ItemPage, clear = false): string {
  const drawn = drawnOf(CATALOG, page)
  const rects = [...drawn.bodies.map(b => b.rect), ...drawn.paths.flatMap(p => p.parts.map(x => x.rect))]
  const pts = drawn.paths.flatMap(p => p.points)
  const x1 = Math.max(400, ...rects.map(r => r.x + r.w), ...pts.map(p => p.x)) + 20
  const y1 = Math.max(300, ...rects.map(r => r.y + r.h), ...pts.map(p => p.y)) + 20
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" width="${x1}" height="${y1}" viewBox="0 0 ${x1} ${y1}">`]
  if (!clear) out.push(`<rect width="${x1}" height="${y1}" fill="white"/>`)
  for (const b of drawn.bodies) {
    out.push(box(b.rect, `fill="none" stroke="#555" stroke-width="${b.ancestors.length === 0 ? 2 : 1}"`))
    for (const part of b.parts) out.push(box(part.rect, `fill="#7ab" fill-opacity="0.25" stroke="none"`))
    out.push(`<text x="${b.rect.x + 3}" y="${b.rect.y + 11}" font-size="10" fill="#555">${b.id.slice(0, 4)}</text>`)
  }
  for (const p of drawn.paths) {
    out.push(
      `<polyline points="${p.points.map(q => `${q.x},${q.y}`).join(" ")}" fill="none" stroke="#d33" stroke-width="2"/>`,
    )
    for (const part of p.parts) out.push(box(part.rect, `fill="#fc6" fill-opacity="0.5" stroke="none"`))
  }
  out.push("</svg>")
  return out.join("\n")
}
