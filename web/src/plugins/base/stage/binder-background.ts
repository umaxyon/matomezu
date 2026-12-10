// バインダ背景を敷くか（ページの設定の項目。バインダ背景を持つタイプが、タイプの binderBackground.setting に名指す）:
// laid はそのページの下にバインダのバインダ背景を敷き、not-laid は敷かない
import { z } from "zod"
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
