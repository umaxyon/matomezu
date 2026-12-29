// AI が書くページの名前の決まり: ページのタイプは、名前を受ける形（pageTitleInput。字数の上限など）を名乗れる。
// AI がページを作る・名前を変えるとき（page-add・page-update・entry-rename）は、その形で確かめ、合わなければ形の文で断る。利用者が付ける名前と、ページのデータの形には効かない（形より長い名前のページも読める）
import type { z } from "zod"
import { type Actor, isAI } from "../../../core/actor"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined } from "../../../core/def/action"

// ページの名前を受ける形（定義オブジェクトの拡張ポイントに書き足す。無いタイプは、空でない名前なら何でも受ける）
declare module "../../../core/catalog" {
  interface PageTypeExtras {
    pageTitleInput?: z.ZodType<string>
  }
}

// タイプ type のページに、アクター actor が付ける名前 title の断り（受けるなら undefined。機能台帳に無いタイプも undefined で、タイプが無いことはページを足す withNewPage が断る）
export function titleDeclined(
  catalog: CoreCatalog,
  actor: Actor,
  type: string,
  title: string | undefined,
): Declined | undefined {
  const input = title === undefined || !isAI(actor) ? undefined : catalog.pageTypes.get(type)?.pageTitleInput
  const parsed = input?.safeParse(title)
  return parsed && !parsed.success
    ? { declined: parsed.error.issues.map(i => `title: ${i.message}`).join("; ") }
    : undefined
}
