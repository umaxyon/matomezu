// 画像の並び（アセットの id）を、形を確かめずに読む（手紙の郵便と送信箱のレターの assetsOf・郵便箱の画面が使う。id の形でない物は除く）
import { ASSET_ID } from "../assets/kinds"
import { kit } from "../kit"

export const imagesIn = (images: unknown): readonly string[] =>
  Array.isArray(images) ? images.filter(id => ASSET_ID.safeParse(id).success) : []

// 郵便（のレコード）record が手紙なら、その添えた画像（手紙でなければ空）
export const letterImagesOf = (record: unknown): readonly string[] => {
  const m = record as { mail?: unknown; props?: { images?: unknown } } | null
  return m?.mail === kit.name("letter") ? imagesIn(m.props?.images) : []
}
