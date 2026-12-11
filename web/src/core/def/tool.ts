// 道具の定義: ステージか、ステージを並べないスクリーンで、ポインタが何をするか。道具は組（ToolSetDef）にまとめ、ページのタイプ（PageTypeDef の tools）と
// ステージを並べないスクリーンの定義（ScreenDef の tools）が、使う組を id で名指す。
// 道具で何をするかは、描くビュー（プレゼンテーション・アイテム・スクリーンのビュー）が今の道具の定義を見て決める。土台が見るのは pans・performs・joins・usable（と usable が読む readsSubjects）と、組の places だけ:
// pans はステージをドラッグすると紙をずらす道具、
// joins は道具が入る組（台帳アセンブルで組の並びの後ろに足す。名乗った組が機能台帳に無くても error にしない）、
// performs はその道具で行うアクション（ステージなら開いているページで、スクリーンなら定義の toolsOn が答えるレコードで問い、どれも認可ステップに止められるなら、
// その道具は使えず、組の使える道具に替わる。表に無いアクションは W012）。usable が使えない・その所には無いと答えたときも同じ。
// その所には無いと答えた道具は、道具を並べて見せる所（道具の切り替え・右プレスメニュー）に出さず、使えない道具は並べたまま押せなくする。
// ほかのプラグインが道具ごとに読むものは、読む側が ToolExtras（定義オブジェクトの拡張ポイント）に書き足す。
// アイコンは、見た目を結ぶとき（ui/plugin.ts の toolIcons）にこの id で結ぶ

import type { NO_BOOK, NO_PAGE } from "../book"
import type { ActionId, ToolExtras, ToolId, ToolSetExtras, ToolSetId } from "../catalog"
import type { CoreCatalog } from "../core-catalog"
import type { Library } from "../folders"
import type { MessageKey } from "../i18n/i18n"
import type { RecordReader } from "../record-source"
import type { NO_RECORD } from "../records"

// 道具が入る組: どの組にも（EVERY_TOOL_SET）か、組の id の並び
export const EVERY_TOOL_SET = "every"
type ToolJoins = typeof EVERY_TOOL_SET | readonly ToolSetId[]

// 道具を使えるかを問う所: ステージなら開いているブック（ブックの外のページか、何も開いていなければ NO_BOOK）とページ（無ければ NO_PAGE）、
// ステージを並べないスクリーンならスクリーンの定義 screen と開いたときに渡された値 props、定義の toolsOn が答えるレコード
// （答えないか、コントロールセンターと答えれば NO_RECORD）
export type ToolPlace =
  | { readonly in: "stage"; readonly book: string | typeof NO_BOOK; readonly page: string | typeof NO_PAGE }
  | {
      readonly in: "screen"
      readonly screen: string
      readonly props: unknown
      readonly record: { readonly kind: string; readonly id: string } | typeof NO_RECORD
    }

// usable の答え: 使える・使えない（並べたまま押せなくする）・その所には無い（並べない）
export const TOOL_USABLE = "usable"
export const TOOL_UNUSABLE = "unusable"
export const TOOL_ABSENT = "absent"
export type ToolUsability = typeof TOOL_USABLE | typeof TOOL_UNUSABLE | typeof TOOL_ABSENT

// usable が受ける物: 隠しページ抜きの書庫と、readsSubjects で名乗った種類だけを読むレコードの読み口と、機能台帳
export interface ToolUsableInput {
  library: Library
  read: RecordReader
  catalog: CoreCatalog
}

export interface ToolDef<Tt extends string = MessageKey> extends ToolExtras {
  id: string // 本当の id（例: @matomezu/base:hand）
  title: Tt
  pans?: boolean
  performs?: readonly ActionId[]
  joins?: ToolJoins
  // usable の input の read で読むレコードの種類（無ければ、どの種類も none と空）
  readsSubjects?(catalog: CoreCatalog): readonly string[]
  // 問う所 place で使えるか（無ければ使える）。同じ入力なら同じ答えを返す
  usable?(place: ToolPlace, input: ToolUsableInput): ToolUsability
}

// 道具の組。並びは回す順で、先頭が初めの道具（ほかのプラグインの道具も、本当の id で並べられる）。joins で入る道具は、組の並びの後ろに足す
export interface ToolSetDef extends ToolSetExtras {
  id: string
  tools: readonly ToolId[]
  // 組のうち、アイテムを置く道具（tools のどれか: E094。置こうとすると、この道具に替える）。ステージを並べないスクリーンが名指す組には書けない（置く紙が無い: E091）
  places?: ToolId
}
