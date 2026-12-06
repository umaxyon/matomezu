// 画像を添える所の見た目: 画像を大きく見るダイアログのビューと、画像を添えられるテキストForm（プラグインにも出す）
import { IMAGE_VIEW_DIALOG } from "./dialogs"
import { ImageViewDialog } from "./ImageViewDialog"

export { ImageTextArea } from "./ImageTextArea"
export { ImageThumbs } from "./ImageThumbs"

// 画像を添える所のダイアログのビュー
export const IMAGE_ATTACH_DIALOG_VIEWS = {
  [IMAGE_VIEW_DIALOG.id]: ImageViewDialog,
}
