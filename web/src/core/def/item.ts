// アイテムの定義: データに残り、画面に置かれるもの（名詞）。並べ方は知らず、自分の形・大きさ・ケイパビリティ・項目の形だけを持つ。
// kind はアイテムのタイプで、kind ごとに持つ項目が変わる。置いたアイテムのデータの外枠（id・位置・つなぐ相手）は kind ごとに土台が決める（core/placed.ts のスキーマ）
import type { z } from "zod"
import type { CapabilityTable, ConnectorItemExtras, ShapeItemExtras } from "../catalog"
import type { Size } from "../geom"
import type { MessageKey } from "../i18n/i18n"
import type { Migrations } from "./migrate"
import type { TokenDef } from "./theme"

// アイテムが持つケイパビリティ（core/catalog.ts の CapabilityTable の名前）。土台とプラグインの処理が、アイテムに何ができるかを見るのに使う
type Capability = keyof CapabilityTable & string

interface ItemBase<Tt extends string = MessageKey> {
  id: string // 本当の id（「プラグインの id:名前」。例: @matomezu/box:shape-box）。データはこれで参照する
  version?: number // 定義の版（項目の形が変わったら上げる。書かなければ 1）
  migrate?: Migrations // 古い版のアイテムを今の版にする関数（core/def/migrate.ts）
  title: Tt
  capabilities: readonly Capability[]
  props: z.ZodType // 置いたアイテムが持つ項目の形
  tokens: readonly TokenDef[] // 描くのに使うテーマキー
  // ほかのプラグインが持つテーマキー（kit.plugin の tokens）の id。名指して、自分のテーマキーと同じに使う（core/token-scope.ts）
  borrowedTokens?: readonly string[]
}

// 置いた形のデータ（外枠の id・左上・大きさ・子の形と、項目 props と中身のフィールド）
export interface ShapeData<P = unknown> {
  id: string
  x: number // 子の形は親の左上から、ページの形は紙の左上から
  y: number
  item: string
  w?: number
  h?: number
  edgeAttachment?: { side: "top" | "right" | "bottom" | "left"; ratio: number } // 親の縁に付ける辺と、その左端か上端からの割合
  scale?: number // slide に置いた、中身ごと拡大して描く形の拡大率（ページのタイプの slide.scaled の形だけが持つ。w・h は拡大した外の大きさ）
  props: P
  shapes?: readonly ShapeData[] // 子の形の並び（重ねの順）。持てるのはケイパビリティ nests のある形だけ
}

// 置いた線のデータ（from から to へ。同じ形なら自分に戻る線）
export interface ConnectorData<P = unknown> {
  id: string
  item: string
  from: string
  to: string
  props: P
}

// 形の追加のダイアログに渡す値: page は置くページ。place は、ダイアログが決めた項目の値 props で形を置いて選ぶ（置く所と、置く・選ぶ・断りの文は開いた側が持つ）。
// 置けたら WRITTEN、断られたら断りの文を返す（ダイアログは閉じずにその文を出す）
export interface ShapeAddArgs {
  page: string
  place(props: Readonly<Record<string, unknown>>): MessageKey | typeof WRITTEN
}
// 形の編集のダイアログに渡す値: ページと、置いた形の id。update は、ダイアログが決めた項目の値 props（変える項目だけ。null の項目は消す）を形に書く
// （書くアクションと断りの文は開いた側が持つ: 紙の上の形とページの slide の形で、書くアクションが違う）。書けたら WRITTEN、断られたら断りの文を返す
export interface ShapeEditArgs {
  page: string
  item: string
  update(props: Readonly<Record<string, unknown>>): MessageKey | typeof WRITTEN
}
// 追加・編集のダイアログに渡す place・update が、書けたときに返す値（断りの文の代わり）
export const WRITTEN = "written" as const

// 画面に置ける形。D は置いたデータの型（項目と中身の型が決まったもの）
export interface ShapeItemDef<D extends ShapeData = ShapeData, Tt extends string = MessageKey>
  extends ItemBase<Tt>,
    ShapeItemExtras<D> {
  kind: "shape"
  size: Size // 置くときの大きさ
  content?: Readonly<Record<string, z.ZodType>> // 項目のほかに持つ中身のフィールド（リストの行など。どれも書かなくてよい）
  min?: Size // 一番小さい大きさ（大きさを変えられるアイテムだけ）
  // 置く前に中身を決める追加のダイアログ（ShapeAddArgs を受ける）と、中身を変える編集のダイアログ（ShapeEditArgs を受ける）の id。
  // 追加が無ければそのまま置き、編集が無ければ「設定」を出さない。受ける値が合うかは definePlugin が型で確かめる
  dialogs?: { add?: string; edit?: string }
  // 置いた形 shape が描くのに中身を使う、ほかのページの id（スクラップの元など。画面は、開いている物と一緒に、そのページの中身も持つ）。無ければ使わない
  drawsFrom?(shape: D): readonly string[]
}

// 2 つの形をつなぐもの（線）。大きさを持たず、つないだ形の位置から形が決まる。
// 置いた形との関係の決まり（holds）を持つ
export interface ConnectorItemDef<D extends ConnectorData = ConnectorData, Tt extends string = MessageKey>
  extends ItemBase<Tt>,
    ConnectorItemExtras<D> {
  kind: "connector"
  holds?(lines: readonly D[], connectable: (id: string) => boolean): boolean
  // 形の種類 from（始点）から to（終点）へつなげるか。書いたらそれが答えの全部で、ケイパビリティ connectable は見ない。
  // 書かなければ、接点ハンドルから引けるのは connectable の形どうしで、perform と読む所は種類を確かめない。機能台帳に無い形については聞かれない（つなげる物として扱う）
  connects?(from: ShapeItemDef, to: ShapeItemDef): boolean
}

// 表に入れるときの型（関数はメソッドの形なので、置いたデータの型の決まった定義も入る）
export type ItemDef = ShapeItemDef | ConnectorItemDef

// 項目の形 P と中身のフィールド C から、置いたデータの型
type ContentOf<C> = { [K in keyof C]?: C[K] extends z.ZodType ? z.output<C[K]> : never }
export type ShapeDataOf<P extends z.ZodType, C = object> = ShapeData<z.output<P>> & ContentOf<C>
export type ConnectorDataOf<P extends z.ZodType> = ConnectorData<z.output<P>>
