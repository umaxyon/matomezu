// 画像を添える所のダイアログ
import { kit } from "../kit"

// 画像を大きく見る（郵便・レター・答えの画像の並びの 1 枚を押すと開く）: 並び images の at 枚目から、前後へ送れる
export const IMAGE_VIEW_DIALOG = kit.defineDialogWith<{ images: readonly string[]; at: number }>()({
  id: "image-view",
  title: "Images",
})
