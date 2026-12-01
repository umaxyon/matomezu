// 画像の並び（アセットの id）を、形を確かめずに読む（手紙の郵便と送信箱のレターの assetsOf が使う。id の形でない物は除く）
import { ASSET_ID } from "../assets/kinds"

export const imagesIn = (images: unknown): readonly string[] =>
  Array.isArray(images) ? images.filter(id => ASSET_ID.safeParse(id).success) : []
