// ページのタイプの定義: ページのデータの形・並べ方の決まり・使えるアイテムとアクションの規定・既定のテーマ。
// アイテムは id かケイパビリティの印で、アクション・テーマは id で参照する（アイテムとアクションはページのタイプを知らない）。ブックはタイプを持たず、タイプの違うページを並べる
import type { z } from "zod"
import type {
  ActionId,
  AnnotationId,
  CapabilityTable,
  DialogId,
  ItemOptionTable,
  PageTypeExtras,
  PresentationId,
  SettingId,
  ThemeId,
  ToolSetId,
} from "../catalog"
import type { CoreCatalog } from "../core-catalog"
import type { MessageKey } from "../i18n/i18n"
import type { PaperRule } from "../paper"
import type { Page } from "../schema/page"
import type { Migrations } from "./migrate"
import type { TokenDef } from "./theme"

// タイプが選んだアイテムに渡す指定（アイテムの id → 指定。指定の形は、アイテムを作ったプラグインが ItemOptionTable に書き足して決める）
type ItemOptions = { readonly [K in keyof ItemOptionTable]?: ItemOptionTable[K] }

// ケイパビリティの印: 並びのその場所に、そのケイパビリティを持つ形を全部入れる（台帳アセンブルが機能台帳の順で id に広げる。並べた物は二度入れない）
export interface CapabilityPick {
  capability: keyof CapabilityTable & string
}

// タイプがアイテムを選ぶ書き方: アイテムの id か、ケイパビリティの印。組み上がった機能台帳のタイプは id だけ（Picked が string）
export type ItemPick = string | CapabilityPick

// 使えるアイテム（allowed。データに置け、画面からも AI からも置ける物）と、アイテムへの指定（渡せるのは allowed のアイテムだけ）
interface ItemChoice<Picked extends ItemPick> {
  allowed: readonly Picked[]
  edgeAttachment?: true // 入れ物の縁に子を付けられる
  options?: ItemOptions
}

// タイプが足す・外すアクション
interface ActionChoice {
  add?: readonly ActionId[]
  without?: readonly ActionId[]
}

// タイプのダイアログ: ページ作成ダイアログ（add。NewPageDialogArgs を受ける）の id で、タイプが自分のものにする。
// 無ければ、ページを受け持つプラグインの既定のダイアログを使う。受ける値が合うかは definePlugin が型で、あるかは台帳アセンブルが確かめる
interface PageDialogs {
  add?: DialogId
}

// PageTypeDef の hideable の値: 隠しページにできるうえ、このタイプのページは隠しページで生まれる
export const BORN_HIDDEN = "born-hidden"

// ページのまとまり方: none は 1 枚ずつ並びに入る。binder は、このタイプのページだけを入れるバインダにいつも入る（エントリ 1 つになるのはバインダ。スライド）
type PageGrouping = "none" | "binder"

// Picked は、アイテムを選ぶ書き方: プラグインが書く定義は ItemPick（印も書ける）、組み上がった機能台帳は string（広げた id の並び）
export interface PageTypeDef<Picked extends ItemPick = string> extends PageTypeExtras {
  id: string // ページのデータの type の値
  version?: number // 定義の版（ページのデータの形が変わったら上げる。書かなければ 1）
  migrate?: Migrations // 古い版のページを今の版にする関数（中のアイテムは先に今の版になっている。core/def/migrate.ts）
  title: MessageKey // タイプの名前
  paper: PaperRule
  // そのタイプのページが土台のフィールドのほかに持つフィールド（ツリーの根など。土台のフィールド kind・id・type・title・paper・orientation・grows・shift・locked・hidden・items・slide・settings と、バインダの lineup とは別の名前）
  fields?: Readonly<Record<string, z.ZodType>>
  dialogs?: PageDialogs
  // このタイプのページを隠しページにできるか（ページの hidden を書けるのは、これを名乗ったタイプのページだけ。プラグインをまたぐ決まりで、メディエーターが行った後に確かめる）。
  // BORN_HIDDEN なら、そのうえ、このタイプのページは隠しページで生まれる（新しく出来たページを、メディエーターが隠しページにして入れる。プラグインは hidden を書かない）
  hideable?: true | typeof BORN_HIDDEN
  grouping: PageGrouping
  // バインダ背景（grouping が binder で slide を本体にするタイプだけ）: そのタイプのバインダは、いつもバインダ背景のページ（同じタイプのページ 1 枚。並びの外）を持ち、
  // その slide を中のページの slide の下に敷く。ページごとに敷くかは、base の設定の項目（バインダ背景を敷くか）をタイプの settings に選んで決める
  binderBackground?: true
  items: ItemChoice<Picked>
  // ページが持つ slide（items とは別の、形だけの並び）に置けるアイテム。形（shape）だけで、並べ方の決まりも線も使わない。無ければページは slide を持たない
  // background を書くと、slide はページの背景（items の下に敷き、背景編集モードで直す）。書かなければ slide がページの本体（スライド）。
  // scaled は、allowed のうち中身ごと拡大して描く形（items。allowed と同じ書き方で、印は allowed の中から選ぶ）と、置いたときの拡大率（scale）。
  // その形を置いた物は拡大率（scale）を持つ
  slide?: { allowed: readonly Picked[]; background?: true; scaled?: { items: readonly Picked[]; scale: number } }
  // 使えるアクションは、タイプが選んだ物に付いて来る（アクションの attach）。add はそのタイプだけのアクション、without は使わせないアクション
  actions: ActionChoice
  theme: ThemeId // 既定のテーマ
  presentation: PresentationId // プレゼンテーション（core/def/presentation.ts。描くビューはプレゼンテーションの id で結ぶ）
  tokens: readonly TokenDef[] // ページの画面を描くのに使うテーマキー
  // ほかのプラグインが持つテーマキー（kit.plugin の tokens）の id。名指して、自分のテーマキーと同じに使う（core/token-scope.ts）
  borrowedTokens?: readonly string[]
  tools?: ToolSetId // ステージで使う道具の組の id（core/def/tool.ts。無ければ道具を使わない）
  // データの形の外の決まり（アイテムどうしの関係）。守っていれば true。
  // アクションの結果と、残しておいたブックを読むときに確かめる（守っていなければ、アクションは断り、残しておいたブックのそのページは読めないページ（warning W029）として、読めない物のフォルダへ移る。データは捨てない）
  holds?(page: Page, catalog: CoreCatalog): boolean
  // ページに持たせる設定の項目（holder が "page" の設定の定義の id。core/def/setting.ts）。base のアクション page-update が受け付ける
  settings?: readonly SettingId[]
  // 使わせないアノテーションの種類の id（無ければ、どの種類も使える。core/def/annotation.ts）
  // アノテーション: without は使わない種類、texts はスパン（core/text-span.ts）を付けられるフィールド（fields に在る、文字列のフィールド）
  annotations?: { without?: readonly AnnotationId[]; texts?: readonly string[] }
  // ページが指すアセット（画像のバイト列。常駐がブックのデータとは別に持つ）の id。常駐が、どのページからも指されないアセットを消すのに数える（core/assets.ts）。AI の read_image が見せるアセットも、これで引く（1 つを指すページだけ見せる）。
  // アセットを指すタイプだけが書く。ページのほかにアセットを指してよい物は core/assets.ts
  assetsOf?(page: Page): readonly string[]
}

// タイプのページに置けるアイテムの id: ページの items の候補と、ページの slide に置くアイテム
export const placeableOf = (type: Pick<PageTypeDef, "items" | "slide">): readonly string[] => [
  ...type.items.allowed,
  ...(type.slide?.allowed ?? []),
]

// タイプ type が、slide に置いたアイテム item を中身ごと拡大して描くなら、置いたときの拡大率（描かないなら undefined）
export const slideScaledOf = (type: Pick<PageTypeDef, "slide">, item: string): number | undefined => {
  const scaled = type.slide?.scaled
  return scaled?.items.includes(item) ? scaled.scale : undefined
}

// ページの slide が、そのタイプでは背景か（タイプが slide に background を書いていれば背景。書いていなければ、slide はページの本体）
export const slideIsBackground = (type: Pick<PageTypeDef, "slide">): boolean => type.slide?.background === true

// タイプ type のバインダが、バインダ背景を持つか（読む側は自分で推し量らず、これで見る）
export const hasBinderBackground = (type: Pick<PageTypeDef, "binderBackground"> | undefined): boolean =>
  type?.binderBackground !== undefined

// ステージが直している並び: ページの items か、ページの slide（背景のタイプでは背景。本体のタイプでは、いつも items のまま）か、
// 開いているページのバインダのバインダ背景のページ（binder-background。バインダ背景を持つタイプだけ。直すのはそのページの slide）
export type EditList = "items" | "slide" | "binder-background"

export function definePageType<const T extends PageTypeDef<ItemPick>>(def: T): T {
  return def
}
