// シェイプの見た目: 絵ごとのビューとアイコン、追加のダイアログ（シェイプを作ったプラグインが、絵ごとの追加のダイアログに結ぶ）と、base の編集のダイアログ

import { AddArtDialog, addArtDialogOf, EditArtDialog } from "./ArtDialog"
import { artIcon, artView, CaptionedFigure, FigureCaption } from "./ArtView"
import { ART_EDIT_DIALOG } from "./art"
import { FacingPicks } from "./FacingPicks"
import type { Picture } from "./picture"

export { AddArtDialog, artIcon, artView, CaptionedFigure, FacingPicks, FigureCaption }

export const ART_DIALOG_VIEWS = { [ART_EDIT_DIALOG.id]: EditArtDialog } as const

// defineArt で作ったシェイプたち arts の見た目の結び（definePluginUi の items と dialogViews に入れる）: 絵ごとのビューとアイコン、追加のダイアログ
export function artUiOf<const A extends { item: { id: string }; add: { id: string }; picture: Picture }>(
  arts: readonly A[],
) {
  return {
    items: Object.fromEntries(
      arts.map(a => [a.item.id, { view: artView(a.picture), icon: artIcon(a.picture) }]),
    ) as Record<A["item"]["id"], { view: ReturnType<typeof artView>; icon: ReturnType<typeof artIcon> }>,
    dialogViews: Object.fromEntries(arts.map(a => [a.add.id, addArtDialogOf(a.picture)])) as Record<
      A["add"]["id"],
      ReturnType<typeof addArtDialogOf>
    >,
  }
}
