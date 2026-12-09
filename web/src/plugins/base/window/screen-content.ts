// スクリーンの定義の content（window/index.ts で拡張ポイントに書き足したメソッド）から、開いた 1 枚の鳥レンジ表示対象を引く。
// 書かなければ、showsRecord を名乗るスクリーンはそのレコード、どちらも無ければ中身を持たない
import { NO_CONTENT } from "../../../core/annotation"
import type { ScreenDef } from "../../../core/def/screen-def"
import type { BirdContent } from "../stand/bird-range"
import { checkedShown, type ShownContext } from "../utils/shown"

// 定義 def のスクリーンを値 props で開いたときの鳥レンジ表示対象（props が定義の形に合わなければ NO_CONTENT）
export function screenContentOf(def: ScreenDef | undefined, props: unknown, ctx: ShownContext): BirdContent {
  if (!def || (!def.content && !def.showsRecord)) return NO_CONTENT
  const parsed = def.props.safeParse(props)
  if (!parsed.success) return NO_CONTENT
  if (def.content) return checkedShown("screen", def.id, def.content(parsed.data, ctx))
  return def.showsRecord ? { kind: def.showsRecord.kind, id: def.showsRecord.idOf(parsed.data) } : NO_CONTENT
}
