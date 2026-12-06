// 画像のプラグインの見た目: 画像のページのアイコン・画像のビュー（と紙の画面の右クリックのメニュー・ファイルからページを作る口）・取り込むダイアログ
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { IMAGE_PLUGIN } from "."
import { IMAGE, IMAGE_CONTEXT, IMAGE_PRESENTATION, IMAGES, IMPORT_IMAGES_DIALOG } from "./image"
import { kit } from "./kit"
import { MENU_ROW_ICONS } from "./menu-icons"
import { ImageIcon, ImagesFolderIcon } from "./type-icon"
import { IMAGE_FROM_FILE, ImageScrap, ImageSheet, ImageView, ImportImagesDialog } from "./view/ui"

export const IMAGE_UI = definePluginUi(IMAGE_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [{ id: kit.name("image-context"), title: kit.message("Right-click: image"), kind: "page" }],
  pageTypeIcons: { [IMAGE.id]: <ImageIcon /> },
  systemFolderIcons: { [IMAGES.id]: <ImagesFolderIcon /> },
  presentationViews: {
    [IMAGE_PRESENTATION.id]: {
      view: ImageView,
      printSheet: ImageSheet,
      scrapView: ImageScrap,
      pageFromFile: IMAGE_FROM_FILE,
      contextMenus: [IMAGE_CONTEXT],
    },
  },
  dialogViews: { [IMPORT_IMAGES_DIALOG.id]: ImportImagesDialog },
  commandIcons: {
    [kit.name("import-images")]: MENU_ROW_ICONS.import,
    [kit.name("scrap-make")]: MENU_ICONS.scrap,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/image:image-context": Record<string, never> // 紙の画面（何も受け取らない）
  }
}
