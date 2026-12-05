// アセットの形: id の形と、置き場が受ける画像の種類（base の入口が出す）
import { z } from "zod"
import { idRef } from "../../../core/id-ref"

// アセットの id の形（中身の sha256 の 16 進。常駐の internal/server/assets.go の assetIDPattern と同じ）
export const ASSET_ID = idRef(z.string().regex(/^[0-9a-f]{64}$/))

// アセットの置き場が受ける画像の種類（ファイルを選ぶ窓と落とした物を見分けるのに使う。中身で見分けるのはホスト。internal/server/assets.go）
export const ASSET_MIME_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/svg+xml"] as const
