// お気に入りの見た目: お気に入りのフォルダの中身の代わりに出す一覧（FavoritesView.tsx）
import { definePluginUi } from "../../plugin-api/ui"
import { defineSystemFolderView } from "../base/ui"
import { FAVORITES_FOLDER, FAVORITES_PLUGIN } from "."
import { FavoritesView } from "./FavoritesView"
import { kit } from "./kit"

const FAVORITES_FOLDER_VIEW = defineSystemFolderView({
  id: kit.name("favorites-view"),
  folder: FAVORITES_FOLDER.id,
  view: FavoritesView,
})

export const FAVORITES_UI = definePluginUi(FAVORITES_PLUGIN, { widgets: [FAVORITES_FOLDER_VIEW] })

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/favorites:favorites-view": typeof FAVORITES_FOLDER_VIEW
  }
}
