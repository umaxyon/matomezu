// ページのタイプ type のページが受ける形: ページの設定の項目（settings）と、タイプがページに足したフィールドの、作るとき（fields.add）・直すとき（fields.update）の形。
// 項目やフィールドの無いタイプは null。AI にはページのタイプの全文で見せる（engine/ai-catalog.ts。ホストのエンジンだけが読み、プラグイン API には出さない）。
// ページを足す・直すアクションの引数は、形を持たずにページのタイプの全文を指す

import type { z } from "zod"
import type { CoreCatalog } from "../../../core/core-catalog"
import { settingsPatchOf } from "../book-settings"
import { fieldsShapeOf } from "./page-fields"

interface PageTypeShapes {
  settings: z.ZodObject | null
  fields: { add: z.ZodObject | null; update: z.ZodObject | null }
}

export const pageTypeShapes = (catalog: CoreCatalog, type: string): PageTypeShapes => ({
  settings: settingsPatchOf(catalog, type),
  fields: { add: fieldsShapeOf(catalog, type, "add"), update: fieldsShapeOf(catalog, type, "update") },
})
