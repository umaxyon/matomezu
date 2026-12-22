// お気に入りの見た目: お気に入りのフォルダの中身の代わりに出す一覧（FavoritesView.tsx）と、星の絵（star.tsx）
import { definePluginUi } from "../../plugin-api/ui"
import { defineSystemFolderView } from "../base/ui"
import { FAVORITE_ADD_OF, FAVORITE_REMOVE_OF, FAVORITES_FOLDER, FAVORITES_PLUGIN } from "."
import { FavoritesView } from "./FavoritesView"
import { kit } from "./kit"
import { FavoritesFolderIcon, FILLED_STAR_ICON, STAR_ICON } from "./star"

const FAVORITES_FOLDER_VIEW = defineSystemFolderView({
  id: kit.name("favorites-view"),
  folder: FAVORITES_FOLDER.id,
  view: FavoritesView,
})

export const FAVORITES_UI = definePluginUi(FAVORITES_PLUGIN, {
  widgets: [FAVORITES_FOLDER_VIEW],
  systemFolderIcons: { [FAVORITES_FOLDER.id]: <FavoritesFolderIcon /> },
  commandIcons: { [FAVORITE_ADD_OF.id]: STAR_ICON, [FAVORITE_REMOVE_OF.id]: FILLED_STAR_ICON },
})

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/favorites:favorites-view": typeof FAVORITES_FOLDER_VIEW
  }
}
