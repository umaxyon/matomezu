// 図面のアクションとコマンドとダイアログ: ページの形を、上下左右の並びを変えずに列と行にそろえ、隣り合う形の間を空ける（自動で整列。確かめてから行う）。
// 並べ方は align.ts の alignShapes で、親が同じ形どうしごとに、入れ子の箱の中の子から先に並べる（箱は子まで入る大きさに base が広げる）。
// そろえる端の選び方と、押すだけか詰めるかの候補を、線のもつれ（base の tangleScore）で比べて選ぶ（同じ位置になった候補は 1 つに）。
// 並べ直したら線の手で直した途中の区間を外す（つなぐものの定義の unpin。端の固定は形についていくので残し、unpinEnds なら外す）。紙に収まらなければ、紙の中へずらし、
// 間隔を小さくして試し、元の間より広げない形でも収まらなければ断る（可変ページは紙の外へはみ出してよく、印刷区画が増える）
import { z } from "zod"
import {
  type CoreCatalog,
  connectorsOf,
  type ItemPage,
  type PlacedShape,
  pageItemsOf,
  SHOWN_KINDS,
  type ShapeData,
  shapesOf,
  walkShapes,
} from "../../../plugin-api"
import {
  edgesFit,
  extentOf,
  growOf,
  hasOpenedPage,
  NO_EXTENT,
  NO_GROW,
  NO_SIZE,
  pageContext,
  paperSize,
  pathTextSizes,
  pickLeastTangled,
  placedSize,
  settleEdges,
  tangleScore,
  tidyPage,
  unpinPage,
} from "../../base"
import { type AlignLink, type AlignOptions, alignShapes } from "./align"
import { kit } from "./kit"

// 隣り合う形の間の最小と、線のキャプションの両脇の余白（収まらなければ次の詰めた間で試す。最後は元の間より広げない）
const GAPS: readonly Pick<AlignOptions, "gap" | "capPad" | "noWider">[] = [
  { gap: 40, capPad: 12, noWider: false },
  { gap: 24, capPad: 12, noWider: false },
  { gap: 24, capPad: 12, noWider: true },
]
// 並べた形と紙の端の間
const ALIGN_MARGIN = 16

// 形 shape の子孫の id
const descendants = (shape: ShapeData): string[] => (shape.shapes ?? []).flatMap(c => [c.id, ...descendants(c)])

// ページ page の形を、o の並べ方で並べたページ（線の端の固定はそのまま）。captions は線ごとのキャプションの大きさ（base の pathTextSizes）
function arranged(
  catalog: CoreCatalog,
  page: ItemPage,
  captions: ReadonlyMap<string, { w: number; h: number }>,
  o: AlignOptions,
): ItemPage {
  const lines = connectorsOf(page)
  // 親が同じ形 shapes を並べた並び（子から先に）
  const level = (shapes: readonly ShapeData[]): ShapeData[] => {
    const inner = shapes.map(s => (s.shapes ? { ...s, shapes: level(s.shapes) } : s))
    const sized = inner.flatMap(s => {
      if (s.edgeAttachment) return []
      const size = placedSize(catalog, s as PlacedShape)
      return size === NO_SIZE ? [] : [{ id: s.id, x: s.x, y: s.y, ...size }]
    })
    // 線の端を、この並びのどの形の中にあるかで読み替える
    const owner = new Map(inner.flatMap(s => [s.id, ...descendants(s)].map(id => [id, s.id] as const)))
    const links: AlignLink[] = lines.flatMap(l => {
      const from = owner.get(l.from)
      const to = owner.get(l.to)
      if (!from || !to || from === to) return []
      return [{ from, to, ...(captions.get(l.id) ?? { w: 0, h: 0 }) }]
    })
    const at = alignShapes(sized, links, o)
    return inner.map(s => {
      const p = at.get(s.id)
      return p && (p.x !== s.x || p.y !== s.y) ? { ...s, ...p } : s
    })
  }
  const top = level(shapesOf(page))
  const byId = new Map(top.map(s => [s.id, s]))
  return { ...page, items: pageItemsOf(page).map(i => (byId.get(i.id) as PlacedShape | undefined) ?? i) }
}

// ページ page の形を、全体ずらして紙の中に入れたページ。入らなければ null（grows なら、紙の右と下へはみ出してよい）
function onPaper(catalog: CoreCatalog, page: ItemPage, grows: boolean): ItemPage | null {
  page = settleEdges(catalog, page)
  const ext = extentOf(catalog, page, pageContext(catalog, page).setting)
  if (ext === NO_EXTENT) return page
  const paper = paperSize(catalog, page)
  const fits = (len: number, room: number) => grows || len <= room - ALIGN_MARGIN * 2
  if (!fits(ext.w, paper.w) || !fits(ext.h, paper.h)) return null
  // 左と上ははみ出さないように、右と下は紙の中に戻せるだけ
  const shift = (start: number, len: number, room: number) =>
    start < ALIGN_MARGIN ? ALIGN_MARGIN - start : grows ? 0 : Math.min(0, room - ALIGN_MARGIN - (start + len))
  const dx = shift(ext.x, ext.w, paper.w)
  const dy = shift(ext.y, ext.h, paper.h)
  if (dx === 0 && dy === 0) return page
  const moved = new Map(shapesOf(page).map(s => [s.id, { ...s, x: s.x + dx, y: s.y + dy }]))
  return { ...page, items: pageItemsOf(page).map(i => moved.get(i.id) ?? i) }
}

// ページ page を並べ直したページ（線の手で直した途中の区間は外し、端の固定も外すかは unpinEnds）。紙に収まらなければ null
function alignedPage(catalog: CoreCatalog, page: ItemPage, unpinEnds: boolean): ItemPage | null {
  const grows = growOf(catalog, page) !== NO_GROW
  const ends = (p: ItemPage) => unpinPage(catalog, p, unpinEnds)
  const captions = pathTextSizes(catalog, page)
  // 同じ位置になった候補は 1 つに（点数を付ける手間を減らす）
  const seen = new Set<string>()
  for (const gaps of GAPS) {
    const fit: ItemPage[] = []
    for (const pack of [false, true])
      for (const edge of ["near", "center"] as const) {
        const laid = onPaper(catalog, ends(arranged(catalog, page, captions, { ...gaps, edge, pack })), grows)
        const placed = laid && tidyPage(catalog, laid)
        const key = placed && JSON.stringify(walkShapes(placed).map(s => [s.at.x, s.at.y]))
        if (placed && edgesFit(catalog, placed) && key && !seen.has(key)) {
          seen.add(key)
          fit.push(placed)
        }
      }
    const [first, ...rest] = fit
    if (first) return pickLeastTangled([first, ...rest], p => tangleScore(catalog, p))
  }
  return null
}

export const PAGE_ALIGN = kit.defineAction({
  id: "page-align",
  aiDescription:
    "Tidy the shapes of a drawing page without changing their order (which is left of, right of, above or below which): shapes nearly in a column are lined up on the edge they were nearest on (left, middle or right; rows likewise on top, middle or bottom), and shapes side by side get a gap wide enough for the caption of a line between them. Shapes inside a nest box are tidied inside it first. Of these ways (and the same packed closer), the one whose lines cross and overlap least is taken. If none fits on the paper, smaller gaps are tried, then gaps no wider than before. Lines lose their hand-set routes; their fixed ends stay (they move with the shapes) unless unpinEnds is true. It is refused if the shapes do not fit on the paper even with smaller gaps; on a variable page (grows) they may go beyond the paper, adding print areas.",
  title: "Auto align",
  target: "page",
  args: z.strictObject({ unpinEnds: z.boolean().optional() }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const next = alignedPage(ctx.catalog, page, args.unpinEnds ?? false)
    if (!next) return { declined: "the shapes do not fit on the paper, even with smaller gaps" }
    return { next, result: {} }
  },
})

// 自動で整列の確認のダイアログ（ページ page を整える）
export const PAGE_ALIGN_DIALOG = kit.defineDialogWith<{ page: string }>()({
  id: "page-align",
  title: "Auto align",
  content: a => ({ kind: SHOWN_KINDS.page, id: a.page }),
})

// 開いているページを自動で整列する確認のダイアログを開く（紙の右クリックのメニュー）
export const PAGE_ALIGN_COMMAND = kit.defineCommand({
  id: "page-align",
  performs: [PAGE_ALIGN.id],
  permissionScope: "opened-page",
  title: "Auto align…",
  run: (ctx, a) => {
    if (hasOpenedPage(ctx)) a.openDialog(PAGE_ALIGN_DIALOG.id, { page: ctx.page.id })
  },
  when: hasOpenedPage,
})
