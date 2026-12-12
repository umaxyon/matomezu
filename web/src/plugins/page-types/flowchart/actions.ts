// フローチャートのアクションとコマンドとダイアログ: ページの形を流れに沿って並べ直す（自動で整列。確かめてから行う）。
// 開始の形・分岐の形は、タイプが選んだアイテムの中から決めたもの（flowchart.ts の START_ITEMS・BRANCH_ITEMS）。並べ方は align.ts の alignFlow で、流れの向きが右へなら縦と横を入れ替えて使う。
// alignFlow に渡す線の順は、線のもつれが減るように untangle.ts で選ぶ。
// 線でつながった形のまとまりごとに並べ、線を含めた広さで左右に並べて、紙の幅を超えたら折り返す。
// 並べ直したら線の端の固定と手直しを外す（つなぐものの定義の unpin）。紙に収まらなければ間隔を詰めて試し、それでも収まらなければ断る（可変ページは、下へ段を重ね、広いまとまりは右へはみ出して印刷区画を増やすので断らない）
import { z } from "zod"
import {
  type ConnectorData,
  type CoreCatalog,
  connectorsOf,
  type ItemPage,
  type MessageKey,
  type Rect,
  SHOWN_KINDS,
  shapesOf,
} from "../../../plugin-api"
import {
  adaptPage,
  extentOf,
  growOf,
  hasOpenedPage,
  NO_EXTENT,
  NO_GROW,
  pageContext,
  paperSize,
  placedAt,
  rectsOf,
  type SettingReader,
  settingValue,
  tangleScore,
  tidyPage,
  unpinPage,
} from "../../base"
import { alignFlow, type FlowAlignOptions, type FlowItem } from "./align"
import { FLOW_DIRECTION, type FlowDirection, isBranch, isStart } from "./flowchart"
import { kit } from "./kit"
import { chooseLinkOrder } from "./untangle"

// 間隔（線のキャプション Yes / No が入るくらい）。収まらなければ次の詰めた間隔で試す
const GAPS: readonly Omit<FlowAlignOptions, "centerX" | "top">[] = [
  { gapX: 60, gapY: 48, sideDrop: 24 },
  { gapX: 40, gapY: 40, sideDrop: 20 },
]
// 並べ方の候補に点数を付ける回数 × まとまりの形の数の上限（ページ 1 つにつき）。点数を付ける手間は形の数に比例するので、
// 形の多いページでもアクションの時間の上限に収める
const SCORE_BUDGET = 120
// 並べた形と紙の端の間
export const ALIGN_MARGIN = 16

// 流れの向き dir の四角を、下へのときの四角にする（右へなら縦と横を入れ替える。同じ関数で戻せる）
const turn = (r: Rect, dir: FlowDirection): Rect => (dir === "down" ? r : { x: r.y, y: r.x, w: r.h, h: r.w })

// 線でつながった形のまとまりに分ける。並びは、入る線の無い開始の形を持つものが先、次に入る線の無い形を持つもの、
// 同じならページで先に置いた形を持つものが先。まとまりの中の形はページの順
function chartsOf(page: ItemPage, ids: readonly string[]): string[][] {
  const links = connectorsOf(page).filter(c => ids.includes(c.from) && ids.includes(c.to))
  const root = new Map(ids.map(id => [id, id]))
  const find = (id: string): string => {
    const r = root.get(id) as string
    return r === id ? id : find(r)
  }
  for (const l of links) root.set(find(l.from), find(l.to))
  const items = new Map(shapesOf(page).map(s => [s.id, s.item]))
  const entered = new Set(links.filter(l => l.from !== l.to).map(l => l.to))
  const rank = (id: string) =>
    (entered.has(id) ? 2 : isStart(items.get(id) ?? "") ? 0 : 1) * ids.length + ids.indexOf(id)
  const groups = new Map<string, string[]>()
  for (const id of ids) groups.set(find(id), [...(groups.get(find(id)) ?? []), id])
  return [...groups.values()].sort((a, b) => Math.min(...a.map(rank)) - Math.min(...b.map(rank)))
}

// ページの形を流れに沿って並べ直した形の四角（形ごと）。紙に収まらなければ null。
// 線でつながった形のまとまりごとに並べ、線を含めた外枠（base の extentOf）で測って、流れと交わる向き（下へなら横）に間隔を空けて並べる。
// 紙からはみ出すなら折り返して次の段へ。段の中のまとまりは流れの始まりの側（下へなら上）をそろえ、段全体を紙の真ん中に置く。
// setting はそのページで効いている設定の値（線の通り方を測るのに使う）。grows（可変ページ）なら、折り返しと真ん中は紙 1 枚（印刷区画 1 つ）で決め、
// 段は下へいくらでも重ね、紙の幅より広いまとまりは紙の端から置く（印刷区画が増える）
function alignedRects(
  catalog: CoreCatalog,
  page: ItemPage,
  dir: FlowDirection,
  setting: SettingReader,
  grows = false,
): Map<string, Rect> | null {
  const paper = paperSize(catalog, page)
  const rects = rectsOf(catalog, page)
  const shapes = shapesOf(page).filter(s => rects.has(s.id))
  const item = new Map(
    shapes.map(s => {
      const r = turn(rects.get(s.id) as Rect, dir)
      return [s.id, { id: s.id, w: r.w, h: r.h, start: isStart(s.item), branch: isBranch(s.item) }]
    }),
  )
  const charts = chartsOf(
    page,
    shapes.map(s => s.id),
  )
  const room = turn({ x: 0, y: 0, ...paper }, dir)
  const width = room.w - ALIGN_MARGIN * 2
  // まとまり ids を線 links の順で、間隔 gap で並べた形（流れが下へのときの四角）と、そのまとまりの形と線だけを並べた位置に置いたページ
  const layOut = (ids: readonly string[], links: readonly ConnectorData[], gap: (typeof GAPS)[number]) => {
    const members = new Set(ids)
    const at = alignFlow(
      ids.map(id => item.get(id) as FlowItem),
      links.map(c => ({ from: c.from, to: c.to })),
      { centerX: 0, top: 0, ...gap },
    )
    const placed = new Map(
      ids.map(id => {
        const i = item.get(id) as FlowItem
        return [id, { ...(at.get(id) ?? { x: 0, y: 0 }), w: i.w, h: i.h }]
      }),
    )
    const alone = () => {
      const real = new Map([...placed].map(([id, r]) => [id, turn(r, dir)]))
      return unpinPage(catalog, {
        ...page,
        items: placedAt(catalog, page, real).filter(i => members.has(i.id) || links.some(c => c.id === i.id)),
      })
    }
    return { placed, alone }
  }
  // まとまりごとの線の順: 最初の間隔で並べた点数で選び（untangle.ts）、詰めた間隔でも同じ順を使う。
  // 点数を付ける手間は形の数に比例するので、ページ全体で SCORE_BUDGET を、前のまとまりから形の数で割って使う
  let budget = SCORE_BUDGET
  const chosen = charts.map(ids => {
    const limit = Math.floor(budget / ids.length)
    const members = new Set(ids)
    const links = connectorsOf(page).filter(c => members.has(c.from) && members.has(c.to))
    const order = chooseLinkOrder(
      links,
      l => {
        const { placed, alone } = layOut(ids, l, GAPS[0] as (typeof GAPS)[number])
        return {
          key: JSON.stringify([...placed].map(([id, r]) => [id, r.x, r.y])),
          score: () => {
            budget -= ids.length
            return tangleScore(catalog, alone())
          },
        }
      },
      limit,
    )
    return { ids, links: order }
  })
  for (const gap of GAPS) {
    // まとまりごとの並べた形（流れが下へのときの四角）と、線を含めた外枠
    const laid = chosen.map(({ ids, links }) => {
      const { placed, alone } = layOut(ids, links, gap)
      const ext = extentOf(catalog, alone(), setting)
      return { placed, ext: turn(ext === NO_EXTENT ? { x: 0, y: 0, w: 0, h: 0 } : ext, dir) }
    })
    if (!grows && laid.some(c => c.ext.w > width)) continue
    // 段に分ける（隣に置くと紙の幅を超えるなら折り返す）
    const rows: (typeof laid)[] = []
    for (const c of laid) {
      const row = rows[rows.length - 1]
      const used = row ? row.reduce((w, o) => w + o.ext.w, 0) + row.length * gap.gapX : 0
      if (row && used + c.ext.w <= width) row.push(c)
      else rows.push([c])
    }
    const out = new Map<string, Rect>()
    let top = ALIGN_MARGIN
    for (const row of rows) {
      const total = row.reduce((w, o) => w + o.ext.w, 0) + (row.length - 1) * gap.gapX
      let left = Math.max(ALIGN_MARGIN, Math.round((room.w - total) / 2))
      for (const c of row) {
        const dx = left - c.ext.x
        const dy = top - c.ext.y
        for (const [id, r] of c.placed) out.set(id, turn({ ...r, x: r.x + dx, y: r.y + dy }, dir))
        left += c.ext.w + gap.gapX
      }
      top += Math.max(...row.map(c => c.ext.h)) + gap.gapY
    }
    if (!grows && top - gap.gapY > room.h - ALIGN_MARGIN) continue
    return out
  }
  return null
}

// ページ page をそのページに合わせたとき（adaptPage）に変わる形の名前（文言の鍵）。仲間の形はまとめた名前（base が書き足した familyTitle。台形と台形（逆）は「台形」）、
// 同じ名前は 1 つで、ページの順。変わる形が無ければ空
export function adaptedTitles(catalog: CoreCatalog, page: ItemPage): MessageKey[] {
  const adapted = adaptPage(catalog, page, pageContext(catalog, page))
  const before = new Map(shapesOf(page).map(s => [s.id, s]))
  const titles = shapesOf(adapted)
    .filter(s => before.get(s.id) !== s)
    .flatMap(s => {
      const def = catalog.items.get(s.item)
      const title = def?.kind === "shape" ? (def.familyTitle ?? def.title) : def?.title
      return title ? [title] : []
    })
  return [...new Set(titles)]
}

export const PAGE_ALIGN = kit.defineAction({
  id: "page-align",
  aiDescription:
    "Arrange the shapes of a flowchart page along its lines: starting from a rounded or circle shape with no line coming in, the main path is lined up on the middle of the paper and branches go beside it (right first unless another order makes lines cross or overlap less; for a page whose flow direction is right, the main path runs left to right and branches go below first, on the same terms). A line from one diamond to another puts the second diamond beside the first. Shapes not joined by lines make separate charts, placed side by side with their tops level (rows centered on the paper; for the flow direction right, one below another with their left ends level) and wrapped to a new row when the next one would not fit. With adapt true, the shapes are first made to suit the page (trapezoids turn sideways for the flow direction right and upright for down); without it they keep their orientation. Lines lose their fixed ends and hand-set routes. It is refused if the shapes do not fit on the paper even with smaller gaps; on a variable page (grows) it wraps at the paper's width, rows go on downward and a chart wider than the paper starts at its left, adding print areas.",
  title: "Auto align",
  target: "page",
  args: z.strictObject({ adapt: z.boolean().optional() }),
  permissionScope: "page",
  run: (page, args, ctx) => {
    const dir = settingValue(ctx.catalog, page, FLOW_DIRECTION)
    // adapt なら、先に形をそのページに合わせる（台形の向きをページの流れの向きにそろえる）
    const shaped = args.adapt ? adaptPage(ctx.catalog, page, pageContext(ctx.catalog, page)) : page
    const rects = alignedRects(
      ctx.catalog,
      shaped,
      dir,
      pageContext(ctx.catalog, page).setting,
      growOf(ctx.catalog, page) !== NO_GROW,
    )
    if (!rects) return { declined: "the shapes do not fit on the paper, even with smaller gaps" }
    const next = tidyPage(
      ctx.catalog,
      unpinPage(ctx.catalog, { ...shaped, items: placedAt(ctx.catalog, shaped, rects) }),
    )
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
