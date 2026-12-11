// バインダ背景を敷くか（ページの設定の項目。バインダ背景を持つタイプが、タイプの settings に選ぶ）:
// laid はそのページの下にバインダのバインダ背景を敷き、not-laid は敷かない
import { z } from "zod"
import { type CoreCatalog, pageType } from "../../../core/core-catalog"
import { hasBinderBackground } from "../../../core/def/page-type"
import { settingValue } from "../book-settings"
import { kit } from "../kit"

const BinderBackgroundLaidSchema = z.enum(["laid", "not-laid"])
export type BinderBackgroundLaid = z.infer<typeof BinderBackgroundLaidSchema>

export const BINDER_BACKGROUND_LAID = kit.defineSetting({
  id: "binder-background-laid",
  holder: "page",
  title: "Lay binder background",
  schema: BinderBackgroundLaidSchema,
  default: "laid",
})

// ページ page の下に、そのバインダのバインダ背景を敷くか（設定の項目の値。バインダ背景を持たないタイプは not-laid）。
// 敷くかを読む所は、どれもこれで読む
export function binderBackgroundLaidOf(catalog: CoreCatalog, page: { type: string }): BinderBackgroundLaid {
  if (!hasBinderBackground(pageType(catalog, page.type))) return "not-laid"
  return settingValue(catalog, page, BINDER_BACKGROUND_LAID)
}
