// 書きかけ置き場: 窓が持つ、利用者が自由に書き、確定するまで保存しないテキストForm の値（書きかけ）。窓を読み直しても戻る（ホストクライアントが運ぶ）。
// テキストForm は、書いて保存した値と違う間だけ預け、確定した・取り消した・保存した値に戻ったら外す。戻ったときはテキストForm に入れるだけで、アクションは行わない
import { z } from "zod"

// 書きかけの向け先: ページ・ブック・レコードのどれか（無ければ、向け先の無いテキストForm。新しい郵便など）。向け先が無くなった書きかけは運ばない
export type UnfinishedOn = { page: string } | { book: string } | { record: { kind: string; id: string } }

export interface Unfinished {
  plugin: string // 持ち主のプラグイン（書いたテキストForm のプラグイン）
  on?: UnfinishedOn
  form: string // テキストForm の名前（持ち主のプラグインと向け先の中で 1 つ）
  text: string // 書きかけ
  base: string // 書き始めたときの、保存した値
}

// 戻す書きかけが無い
export const NO_UNFINISHED: unique symbol = Symbol("no unfinished")

// 書きかけの鍵（持ち主・向け先・名前で 1 つ）
export const unfinishedKey = (u: Pick<Unfinished, "plugin" | "on" | "form">): string =>
  JSON.stringify([u.plugin, u.on ?? null, u.form])

const OnSchema = z.union([
  z.object({ page: z.string() }),
  z.object({ book: z.string() }),
  z.object({ record: z.object({ kind: z.string(), id: z.string() }) }),
])
const UnfinishedSchema = z.object({
  plugin: z.string(),
  on: OnSchema.optional(),
  form: z.string(),
  text: z.string(),
  base: z.string(),
})

// 運ばれた物 read のうち、書きかけの形に合う物（合わない物は落とす）
export function unfinishedOf(read: unknown): Unfinished[] {
  if (!Array.isArray(read)) return []
  return read.flatMap(r => {
    const got = UnfinishedSchema.safeParse(r)
    if (!got.success) return []
    const { on, ...rest } = got.data
    return [on ? { ...rest, on } : rest]
  })
}
