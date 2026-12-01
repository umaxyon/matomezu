// 下書き（ダイアログとその場の編集）を重ねたページの整え: 下書きで変わった形（どの深さの子の形も）を、
// 形の整え（@matomezu/paper:settle。項目を変えるアクションがかけるもの）に通し、育った形が近づきすぎる形を、確定したときと同じく押して見せる
// （replaceAnywhere。押せなければ押さずに重ねて見せる）。キャプションで広げる所（widenForCaption）は通さない
import {
  type CoreCatalog,
  findShape,
  type ItemPage,
  NO_ITEM,
  type PlacedShape,
  replaceShape,
  walkShapes,
} from "../../../plugin-api"
import { CANNOT_PLACE, NO_SHAPE_DEF, replaceAnywhere, shapeDefOf } from "../../base"
import { kit } from "../kit"

export function settledDraft(catalog: CoreCatalog, page: ItemPage, draft: ItemPage): ItemPage {
  if (draft === page) return draft
  let settled = draft
  const changed: string[] = []
  for (const { shape } of walkShapes(draft)) {
    const before = findShape(page, shape.id)
    if (before === NO_ITEM || !ownChanged(shape, before.shape)) continue
    changed.push(shape.id)
    const def = shapeDefOf(catalog, shape.item)
    const settle = def !== NO_SHAPE_DEF ? def[kit.name("settle")] : undefined
    if (!settle) continue
    const next = replaceShape(settled, shape.id, s => settle(s as never, before.shape as never) as PlacedShape)
    if (next !== NO_ITEM) settled = next
  }
  return changed.length > 0 ? (pushed(catalog, page, settled, changed) ?? settled) : settled
}

// 整えた下書きのページ settled の、変わった形 changed を前の形に戻し（ほかの下書きは残す）、順に押しながら置き直したページ（どれかを置けなければ null）。
// 押す向きは前の位置で離れていた方なので、前の形から置き直す
function pushed(catalog: CoreCatalog, page: ItemPage, settled: ItemPage, changed: readonly string[]): ItemPage | null {
  let next = settled
  for (const id of changed) {
    const before = findShape(page, id)
    const reverted = before === NO_ITEM ? NO_ITEM : replaceShape(next, id, () => before.shape)
    if (reverted === NO_ITEM) return null
    next = reverted
  }
  for (const id of changed) {
    const shape = findShape(settled, id)
    const placed = shape === NO_ITEM ? CANNOT_PLACE : replaceAnywhere(catalog, next, shape.shape, false)
    if (placed === CANNOT_PLACE) return null
    next = placed
  }
  return next
}

// 形 shape が、前の形 before から自分のフィールド（子の並び shapes のほか）を変えたか。子が変わっただけの親は整えない
function ownChanged(shape: PlacedShape, before: PlacedShape): boolean {
  const own = (s: PlacedShape) => Object.entries(s).filter(([k]) => k !== "shapes")
  const was = new Map(own(before))
  const now = own(shape)
  return now.length !== was.size || now.some(([k, v]) => was.get(k) !== v)
}
