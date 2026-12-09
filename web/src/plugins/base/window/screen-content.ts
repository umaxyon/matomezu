// スクリーンの定義の content（base が拡張ポイントに書き足したフィールド）: スクリーンが見せている物（鳥の道具で囲んだ所の表示対象）。
// 書かなければ、showsRecord を名乗るスクリーンはそのレコード、どちらも無ければ中身を持たない
import { NO_CONTENT } from "../../../core/annotation"
import type { ScreenDef } from "../../../core/def/screen-def"
import type { BirdContent } from "../stand/bird-range"

declare module "../../../core/catalog" {
  interface ScreenExtras<P = unknown> {
    content?(props: P): { kind: string; id: string; page?: string }
  }
}

// 定義 def のスクリーンを値 props で開いたときの表示対象（props が定義の形に合わなければ NO_CONTENT）
export function screenContentOf(def: ScreenDef | undefined, props: unknown): BirdContent {
  if (!def || (!def.content && !def.showsRecord)) return NO_CONTENT
  const parsed = def.props.safeParse(props)
  if (!parsed.success) return NO_CONTENT
  if (def.content) return def.content(parsed.data)
  return def.showsRecord ? { kind: def.showsRecord.kind, id: def.showsRecord.idOf(parsed.data) } : NO_CONTENT
}
