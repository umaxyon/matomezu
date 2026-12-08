// 形の定義が名指す追加と編集のダイアログ: 紙の上（paper）とページの slide（slide）の、置く・「設定」を開く所が共に引く
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ShapeAddArgs, ShapeEditArgs } from "../../../core/def/item"
import { type DialogTaking, NO_DIALOG } from "../../../store/dialogs"
import { NO_SHAPE_DEF, shapeDefOf } from "./placed"

// アイテム item の定義が名指す追加と編集のダイアログ（形でないか、定義が書いていないダイアログは NO_DIALOG）。受ける値が ShapeAddArgs・ShapeEditArgs であることは definePlugin が型で、
// 名指したダイアログがあることは台帳アセンブルが確かめる。形の定義の dialogs は id の文字で、型の上で「その値を受けるダイアログ」とは書けないので、その確かめを根拠にここで言い張る
export function shapeDialogsOf(
  catalog: CoreCatalog,
  item: string,
): {
  add: DialogTaking<ShapeAddArgs> | typeof NO_DIALOG
  edit: DialogTaking<ShapeEditArgs> | typeof NO_DIALOG
} {
  const def = shapeDefOf(catalog, item)
  const dialogs = (def === NO_SHAPE_DEF ? {} : (def.dialogs ?? {})) as {
    add?: DialogTaking<ShapeAddArgs>
    edit?: DialogTaking<ShapeEditArgs>
  }
  return { add: dialogs.add ?? NO_DIALOG, edit: dialogs.edit ?? NO_DIALOG }
}
