// 下書き: 決める前の値を、データを変えずに重ねて描く物（ダイアログの下書きと、その場の編集の下書き。この窓の中だけ）。
// アイテム item の項目に props を重ね、content があればアイテムの中身のフィールド（フィールドの名前 → 値。リストの行など）をそれに替える。
// item が無く page があればそのページの、どちらも無ければブックの、設定の項目の変更が props（項目の id → 値。RESET_SETTING は消す）
import { withSettings } from "./book"
import { type ItemPage, NO_ITEM, type PlacedItem, type PlacedShape, replaceShape } from "./placed"

export interface ShownDraft {
  item?: string
  page?: string
  props: Readonly<Record<string, unknown>>
  content?: Readonly<Record<string, unknown>>
}

// ページ page に下書き draft を重ねたページ（ページの設定の項目の下書きは、ページを名指した下書きならそのページにだけ、名指さない下書きならどのページにも）。
// アイテムは、ページのアイテムか、どの深さの子の形も。無ければ page のまま
export function pageWithDraft(page: ItemPage, draft: ShownDraft): ItemPage {
  if (draft.item === undefined)
    return draft.page === undefined || draft.page === page.id ? withSettings(page, draft.props) : page
  const shown = (i: PlacedItem): PlacedItem =>
    ({ ...i, props: { ...(i.props as object), ...draft.props }, ...draft.content }) as PlacedItem
  const top = page.items?.find(i => i.id === draft.item)
  if (top) return { ...page, items: (page.items ?? []).map(i => (i === top ? shown(i) : i)) }
  const replaced = replaceShape(page, draft.item, s => shown(s) as PlacedShape)
  return replaced === NO_ITEM ? page : replaced
}
