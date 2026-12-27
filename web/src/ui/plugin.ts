// 見た目のプラグイン: React を使わないプラグイン（store/plugin.ts）に、そのプラグインのプレゼンテーション・アイテム・設定の項目・ダイアログのビューを結び、
// ウィジェット（スロットに置けるコンポーネント）とコマンドのアイコンを足す。
// ビューは、そのプラグインの id を全部持たないと型の誤り（利用者の設定の項目のビューは書かなくてよい）。ほかのプラグインのビューを差し替えるのは overrides に書いたときだけ。
// 画面に置くインスタンスは、見た目を結んだプラグインだけで作る（MatomezuProvider が型と台帳アセンブルで確かめる）

import { type ComponentType, createElement, type ReactNode } from "react"
import type {
  CommandId,
  ContextMenuId,
  ContextMenuTable,
  DialogId,
  PresentationId,
  PresentationViewExtras,
  SlotId,
  WidgetId,
  WidgetTable,
} from "../core/catalog"
import type { NOT_SET, SettingHolder } from "../core/def/setting"
import { causedText, fail, matomezuError, type Problem, problem } from "../core/errors"
import type { Size } from "../core/geom"
import { isOwnedBy, splitId } from "../core/names"
import type { Page } from "../core/schema/book"
import type { NO_PAGE } from "../core/stage"
import { type Warning, warning } from "../core/warnings"
import type { DialogArgsOf, DialogDef } from "../store/dialogs"
import { type IdsOf, type Plugin, withoutParts } from "../store/plugin"
import type { ArrangeableEntry, ContextMenuDef, MenuDef, PickerMenuDef, SlotDef } from "./arrangement"
import type { ConnectorUi } from "./connector"
import type { AnyWidgetDef } from "./layout"
import { guardMarked, guardNode, guardView, OnStopped, type ViewKind, type ViewOrigin } from "./plugin-view-boundary"

// プレゼンテーションのビューが受け取る物は無い（描くページと操作は、フックが描いている場所から引く。ui/scope.tsx）
export type PresentationViewProps = Record<string, never>
// プレゼンテーションのビュー: 開いたページのタイプが選んだプレゼンテーション（core/def/presentation.ts）のコンポーネント（プレゼンテーションの id で結び、UI マッピングには書かない）。
// ウィジェットと同じく、開く右クリックのメニュー（useContextMenu）を contextMenus に全部書く
export interface PresentationViewDef extends PresentationViewExtras {
  view: ComponentType<PresentationViewProps>
  contextMenus?: readonly ContextMenuId[]
}
// A は開くときに渡された値の型（値を渡さないダイアログは undefined）
export interface DialogProps<A = undefined> {
  args: A
  onClose: () => void
}
// どのダイアログのビューも入る型（表に入れるときに使う。渡す値の型は id ごとに違うので、表の上では見ない）
// biome-ignore lint/suspicious/noExplicitAny: 関数コンポーネントとクラスコンポーネントの両方を受けるには any しかない
type AnyDialogView = ComponentType<DialogProps<any>>
// アイテムのビューに渡す値: 項目（props）・大きさ（紙の上の px）・アイテムの id・
// 中身（形の定義の content に宣言したフィールドの名前 → その値。データに無いフィールドは undefined）・
// 今の倍率（紙の上の 1px が画面の何 px か。倍率を変えると、新しい値で描き直す）
export interface ItemViewProps<Props, Content = Readonly<Record<string, unknown>>> {
  props: Props
  size: Size
  id: string
  content: Content
  zoom: number
  hasChildren: boolean // 子の形を 1 つ以上持っているか（子はビューの外で、子の領域に描く）
}

// アイテムのビューは、そのアイテムの項目（props）のデータを受け取る
export interface ItemUi<Props = never, Content = never> {
  view: ComponentType<ItemViewProps<Props, Content>>
  icon: ReactNode // ツールボックスなどに出すアイコン
  contextMenus?: readonly ContextMenuId[] // ビューが開く右クリックのメニュー
}

// 設定の項目の説明が無いこと（UserSettingControlProps の help）
export const NO_HELP: unique symbol = Symbol("no help")

// 利用者の設定の項目を変えるコンポーネントに渡す値。value は今の値（値が無いか形に合わなければ既定。既定も無ければ NOT_SET）、onChange は値を書き、onReset は値を消す（既定に戻す）。
// 変えさせないときは、並べる側がまとめて押せなくする（コンポーネントは見なくてよい）
export interface UserSettingControlProps<V = unknown> {
  label: string
  help: string | typeof NO_HELP // 項目の短い説明（訳した文。項目の定義が help を持たなければ NO_HELP）。名前の右の「？」の吹き出しに出す
  value: V | typeof NOT_SET
  onChange(value: V): void
  onReset(): void
}
// 設定の項目（core/def/setting.ts）を変えるコンポーネントに渡す値。of は項目を持つ所（ステージエントリかページか。定義の holder と同じ言葉）、value はその所の値（無ければ NOT_SET）、
// inherited は値が無いときに効く値（定義の既定。既定の無い項目なら NOT_SET）。onReset は値を消す（既定に戻す）。
// page は、ページの項目ならそのページ（ステージエントリの項目なら NO_PAGE）。ほかの項目の値やページのタイプで見せ方が変わるコンポーネントが読む
// refused は値 value を書けない理由（訳した文。書けるか、書く前に確かめられなければ NO_REFUSAL）。選択肢を並べるコンポーネントは、書けない選択肢を押せなくして理由を添える
export interface SettingControlProps<V = unknown> extends UserSettingControlProps<V> {
  of: SettingHolder
  inherited: V | typeof NOT_SET
  page: Page | typeof NO_PAGE
  refused(value: V): string | typeof NO_REFUSAL
}
// 設定の項目の値を書けること（SettingControlProps の refused）
export const NO_REFUSAL: unique symbol = Symbol("no refusal")
// ページのタイプがタイプの設定のダイアログに足すコンポーネント（pageSettingsPanes）に渡す値: page は設定を変えるページ、
// disabled は押せなくするか（認可ステップが page-update を止めているとき。ロックなど。並べる側が決めるので、コンポーネントは自分で確かめない）、
// refused はページのフィールドに fields を書けない理由（page-update を書かずに確かめる。訳した文。書けるか、確かめられなければ NO_REFUSAL）。
// 選択肢を並べるなら、書けない選択肢を押せなくして理由を添える
export interface PageSettingsPaneProps {
  page: Page
  disabled: boolean
  refused(fields: Record<string, unknown>): string | typeof NO_REFUSAL
}
// ページのタイプがページ作成ダイアログに足すコンポーネント（newPagePanes）に渡す値: title は作るページの名前（まとまるタイプで新しいバインダを作るときは、
// 打っているバインダの名前でなく、ページに付ける名前）。onChange で、作るページに足す値（ページの設定の項目 settings とページのフィールド fields）を、
// ページの名前から決める関数で渡す（作るときに、そのときの名前で呼ぶ。名前に付いていく値を持てる）。渡さなければ何も足さない
export interface NewPageAdds {
  settings: Readonly<Record<string, unknown>>
  fields: Readonly<Record<string, unknown>>
}
export interface NewPagePaneProps {
  title: string
  onChange(build: (title: string) => NewPageAdds): void
}
// 設定の項目のビュー: 基本設定かタイプの設定のダイアログに並べるコンポーネント
interface SettingUi {
  // biome-ignore lint/suspicious/noExplicitAny: 値の型は項目ごとに違うので、表の上では見ない
  control: ComponentType<SettingControlProps<any>>
}

// 利用者の設定の項目のビュー: 設定の画面に並べるコンポーネント（無ければ、値の形から作った入力を出す）
interface UserSettingUi {
  // biome-ignore lint/suspicious/noExplicitAny: 値の型は項目ごとに違うので、表の上では見ない
  control: ComponentType<UserSettingControlProps<any>>
}

// 画面に置く形（kind が shape）のアイテムの id。線（connector）はプレゼンテーションのビューが描くので、アイテムのビューを持たない
type ShapeIdsOf<P> = P extends { items?: readonly (infer D)[] }
  ? D extends { id: infer I; kind: "shape" }
    ? I
    : never
  : never

// 2 つの形をつなぐ（kind が connector）アイテムの id。形を並べるビューが、つなぐもののビュー（ui/connector.ts）を重ねる
type ConnectorIdsOf<P> = P extends { items?: readonly (infer D)[] }
  ? D extends { id: infer I; kind: "connector" }
    ? I
    : never
  : never

type ItemPropsOf<P, Id> = P extends { items?: readonly (infer D)[] }
  ? D extends { id: Id; props: { _zod: { output: infer O } } }
    ? O
    : never
  : never

// 形の中身のフィールド（content）の、フィールドの名前 → 値の型（データに無ければ undefined）
type ItemContentOf<P, Id> = P extends { items?: readonly (infer D)[] }
  ? D extends { id: Id; content?: infer C }
    ? { readonly [K in keyof NonNullable<C>]?: NonNullable<C>[K] extends { _zod: { output: infer O } } ? O : never }
    : never
  : never

type DialogArgsOfPlugin<P, Id> = P extends { dialogs?: readonly (infer D)[] }
  ? D extends { id: Id } & DialogDef<infer A>
    ? A
    : never
  : never

// そのプラグインに id が無ければ、そのフィールドは書かなくてよい
type Field<Ids, Name extends string, V> = [Ids] extends [never] ? { [n in Name]?: never } : { [n in Name]: V }

type PluginViews<P> = Field<
  IdsOf<P, "presentations">,
  "presentationViews",
  { [id in IdsOf<P, "presentations">]: PresentationViewDef }
> &
  Field<ShapeIdsOf<P>, "items", { [id in ShapeIdsOf<P>]: ItemUi<ItemPropsOf<P, id>, ItemContentOf<P, id>> }> &
  Field<ConnectorIdsOf<P>, "connectors", { [id in ConnectorIdsOf<P>]: ConnectorUi }> &
  Field<IdsOf<P, "settings">, "settingViews", { [id in IdsOf<P, "settings">]: SettingUi }> & {
    userSettingViews?: { [id in IdsOf<P, "userSettings">]?: UserSettingUi }
  } & Field<
    IdsOf<P, "dialogs">,
    "dialogViews",
    { [id in IdsOf<P, "dialogs">]: ComponentType<DialogProps<DialogArgsOfPlugin<P, id>>> }
  > &
  Field<IdsOf<P, "tools">, "toolIcons", { [id in IdsOf<P, "tools">]: ReactNode }>

// ウィジェットが受け取る値（そのウィジェットのコンポーネントの props）
type WidgetProps<W extends WidgetId> = WidgetTable[W] extends { view: (props: infer P) => ReactNode } ? P : never

// ほかのプラグインのビューとウィジェットの差し替え。core/catalog.ts にある id だけ（ウィジェットは置けるスロットを変えず、描くコンポーネントだけを替える）
interface Overrides {
  presentationViews?: { [id in PresentationId]?: PresentationViewDef }
  dialogViews?: { [id in DialogId]?: ComponentType<DialogProps<DialogArgsOf<id>>> }
  widgets?: { [id in WidgetId]?: (props: WidgetProps<id>) => ReactNode }
}

// 列挙の値のアイコン: 絵 1 つ。開け閉めのある物（フォルダなど）は、閉じた絵と開いた絵
export type EnumValueIcon = ReactNode | OpenCloseIcon
interface OpenCloseIcon {
  readonly closed: ReactNode
  readonly open: ReactNode
}
const opensAndCloses = (icon: EnumValueIcon): icon is OpenCloseIcon =>
  typeof icon === "object" && icon !== null && "closed" in icon && "open" in icon

// 列挙の値のアイコンの、出す絵: 開け閉めのある物は open なら開いた絵、でなければ閉じた絵。ほかはその絵
export const enumValueIconAt = (icon: EnumValueIcon, open: boolean): ReactNode =>
  opensAndCloses(icon) ? (open ? icon.open : icon.closed) : icon

// widgets はこのプラグインのウィジェット、commandIcons はメニューなどに出すコマンドのアイコン（無ければ名前の文字だけを出す）、commandIconLooks はその見せ方（書かなければ line）、
// pageTypeIcons はページのタイプのアイコン（ページタブの頭に出す。名乗らないタイプは、通常のファイルの絵）、
// pageSettingsPanes は自分のページのタイプがタイプの設定のダイアログに足すコンポーネント（ページの設定の項目の下に並ぶ。ページのフィールドなどを自分で page-update に書く）、
// newPagePanes は自分のページのタイプが base のページ作成ダイアログに足すコンポーネント（名前と紙の下に並ぶ。dialogs.add でダイアログを名指すタイプは書かない）、
// binderTypeIcons は自分のページのタイプを入れるバインダのアイコン、
// systemFolderIcons は自分が定義したシステムフォルダのアイコン（無ければ通常のフォルダの絵）、
// enumValueIcons は自分が足した列挙の値のアイコン（絵を使う列挙の宣言側が読む。無ければ宣言側が決めた絵）、
// contextMenuRows は自分のメニューが自分で出す行（機能台帳から決まる一覧など。UI マッピングのコマンドの並びの前に出る）、
// dialogContextMenus は自分のダイアログのビューが開く右クリックのメニュー（useContextMenu。ウィジェットと同じく全部書く）、
// dialogSlots は自分のダイアログのビューが描くスロット（<Slot>。ウィジェットの opens と同じく全部書く。ダイアログはどの画面からも開けるので、UI マッピングの確かめでは開ける物に数える）
export type UiParts<P> = PluginViews<P> & {
  widgets?: readonly AnyWidgetDef[]
  // 利用者が並べ替え・隠せる自分のスロット・メニューと、隠せる自分の右クリックのメニュー（ui/arrangement.ts。並べ替えられる物だけ書く）。
  // pickerMenu は、UI マッピングの右プレスボタンの並びを並べ替え・隠せる物として名乗る（ビルトインプラグインだけが名乗れ、インスタンスに 1 つだけ）
  slots?: readonly SlotDef[]
  menus?: readonly MenuDef[]
  contextMenus?: readonly ContextMenuDef[]
  pickerMenu?: PickerMenuDef
  commandIcons?: { [id in IdsOf<P, "commands">]?: ReactNode }
  commandIconLooks?: { [id in IdsOf<P, "commands">]?: IconLook }
  pageTypeIcons?: { [id in IdsOf<P, "pageTypes">]?: ReactNode }
  pageSettingsPanes?: { [id in IdsOf<P, "pageTypes">]?: ComponentType<PageSettingsPaneProps> }
  newPagePanes?: { [id in IdsOf<P, "pageTypes">]?: ComponentType<NewPagePaneProps> }
  binderTypeIcons?: { [id in IdsOf<P, "pageTypes">]?: ReactNode }
  systemFolderIcons?: { [id in IdsOf<P, "systemFolders">]?: ReactNode }
  enumValueIcons?: { [id in IdsOf<P, "enumValues">]?: EnumValueIcon }
  contextMenuRows?: { [M in OwnContextMenuId<P>]?: ContextMenuRows<M> }
  dialogContextMenus?: { [id in IdsOf<P, "dialogs">]?: readonly ContextMenuId[] }
  dialogSlots?: { [id in IdsOf<P, "dialogs">]?: readonly SlotId[] }
  overrides?: Overrides
  checks?: readonly UiCatalogCheckDef[]
}

// 見た目の台帳アセンブルのときの確かめ（ビルトインプラグインだけ。core の台帳の checks と対で、見た目の表とプラグインの定義を見る。追加プラグインが書けば E327）。
// 食い違いがあれば、直す所が分かる文を並べて返す（見た目の台帳アセンブルが error にする）
export type UiCatalogCheckDef = (plugins: readonly Plugin[], ui: UiCatalog) => readonly Problem[]

// プラグイン P が ContextMenuTable に書き足した、自分のメニューの id
type OwnContextMenuId<P> = P extends { id: infer Id extends string } ? ContextMenuId & `${Id}:${string}` : never

// メニューが自分で出す行: コマンドと、その引数・名前・アイコン。出すか・押せるかは、その引数でのコマンドが決める
export interface ContextMenuRow {
  command: CommandId
  args?: unknown
  label: string
  icon?: ReactNode
  iconLook?: IconLook
  // 名前の字の出どころ: message は画面の文言（OS の字のまま）、data はページの名前などデータから来た字（絵文字を描き、1 行で … で切る）
  labelLook: "message" | "data"
  // 選ぶ物の行か: chosen は今選ばれている物（印を付け、開いたときに焦点を置く）、unchosen はほかの選べる物、none は選ぶ物の行でない
  choice: "chosen" | "unchosen" | "none"
  // 名前の右に添える印: locked はロック中の鍵、none は添えない
  lock: "locked" | "none"
}

// アイコンの見せ方（line は線の絵でスキンの色、picture は絵の元の色。書かなければ line）
type IconLook = "line" | "picture"

// メニュー M の行を、開いたときに受け取った物 target から出すフック（中で文言や機能台帳のフックを使える）
export type ContextMenuRows<M extends ContextMenuId = ContextMenuId> = (
  target: ContextMenuTable[M],
) => readonly ContextMenuRow[]
export type PluginUi<P extends Plugin> = P & { ui: UiParts<P> }
// 見た目を結んだプラグインのどれか
export type AnyPluginUi = Plugin & { ui: object }

// 無効にしたプラグインの見た目: 名乗りと文言だけで、見た目の部品は無い（store/plugin.ts の withoutParts）
export const withoutUi = (p: AnyPluginUi): AnyPluginUi => ({ ...withoutParts(p), ui: {} })

export const definePluginUi = <const P extends Plugin>(plugin: P, ui: UiParts<P>): PluginUi<P> => ({ ...plugin, ui })

// インスタンスの見た目の表
export interface UiCatalog {
  presentationViews: ReadonlyMap<string, PresentationViewDef>
  // プレゼンテーションのビューを出したプラグイン（差し替えたなら差し替えたプラグイン）。ビューの定義のほかのビュー（印刷区画など）を描く所が、止めた印に出す
  presentationOwners: ReadonlyMap<string, string>
  items: ReadonlyMap<string, ItemUi>
  connectors: ReadonlyMap<string, ConnectorUi>
  settingViews: ReadonlyMap<string, SettingUi>
  userSettingViews: ReadonlyMap<string, UserSettingUi>
  dialogViews: ReadonlyMap<string, AnyDialogView>
  widgets: ReadonlyMap<string, AnyWidgetDef>
  commandIcons: ReadonlyMap<string, ReactNode>
  commandIconLooks: ReadonlyMap<string, IconLook>
  toolIcons: ReadonlyMap<string, ReactNode>
  pageTypeIcons: ReadonlyMap<string, ReactNode>
  pageSettingsPanes: ReadonlyMap<string, ComponentType<PageSettingsPaneProps>>
  newPagePanes: ReadonlyMap<string, ComponentType<NewPagePaneProps>>
  binderTypeIcons: ReadonlyMap<string, ReactNode>
  systemFolderIcons: ReadonlyMap<string, ReactNode>
  enumValueIcons: ReadonlyMap<string, EnumValueIcon>
  contextMenuRows: ReadonlyMap<string, (target: never) => readonly ContextMenuRow[]>
  dialogContextMenus: ReadonlyMap<string, readonly ContextMenuId[]> // ダイアログの id → そのビューが開く右クリックのメニュー
  dialogSlots: ReadonlyMap<string, readonly SlotId[]> // ダイアログの id → そのビューが描くスロット
  arrangeable: ReadonlyMap<string, ArrangeableEntry> // 並べ替え・隠せるスロット・メニューと、隠せる右クリックのメニュー（id → 種類・名前・持ち主）
  buttonMenus: ReadonlySet<string> // leadMenu を置かないメニュー（ContextMenuDef の kind が button: ボタンから開くメニューと、選ぶ物を並べるだけのメニュー）
  pageMenus: ReadonlySet<string> // ページのメニュー（ContextMenuDef の kind が page）
  // 台帳アセンブルが見つけた warning（追加プラグインの物だけ。並べ替え・隠せるスロットに置けるのに名前の無いウィジェット W046）。画面がホストに知らせる
  warnings: readonly Warning[]
}

interface LooseUi {
  presentationViews?: Record<string, PresentationViewDef>
  items?: Record<string, ItemUi>
  connectors?: Record<string, ConnectorUi>
  settingViews?: Record<string, SettingUi>
  userSettingViews?: Record<string, UserSettingUi>
  dialogViews?: Record<string, AnyDialogView>
  widgets?: readonly AnyWidgetDef[]
  slots?: readonly SlotDef[]
  menus?: readonly MenuDef[]
  contextMenus?: readonly ContextMenuDef[]
  pickerMenu?: PickerMenuDef
  commandIcons?: Record<string, ReactNode>
  commandIconLooks?: Record<string, IconLook>
  toolIcons?: Record<string, ReactNode>
  pageTypeIcons?: Record<string, ReactNode>
  pageSettingsPanes?: Record<string, ComponentType<PageSettingsPaneProps>>
  newPagePanes?: Record<string, ComponentType<NewPagePaneProps>>
  binderTypeIcons?: Record<string, ReactNode>
  systemFolderIcons?: Record<string, ReactNode>
  enumValueIcons?: Record<string, EnumValueIcon>
  contextMenuRows?: Record<string, (target: never) => readonly ContextMenuRow[]>
  dialogContextMenus?: Record<string, readonly ContextMenuId[]>
  dialogSlots?: Record<string, readonly SlotId[]>
  checks?: readonly UiCatalogCheckDef[]
  overrides?: {
    presentationViews?: Record<string, PresentationViewDef>
    dialogViews?: Record<string, AnyDialogView>
    widgets?: Record<string, (props: never) => ReactNode>
  }
}

// 追加プラグイン added のうち、ビルトインプラグイン builtin と依存先 closures[id]（常駐が決めた組。無い物は確かめない）だけで見た目を組めない物と、その訳（E326 と中の error の文）。
// 依存先に書いていないほかの追加プラグインの見た目を差し替えている（overrides）と組めない。利用者が無効にした物も、見た目を結んだままの形で確かめる
export function undeclaredUi(
  builtin: readonly Plugin[],
  added: readonly AnyPluginUi[],
  closures: Readonly<Record<string, readonly string[]>>,
): { plugin: string; reason: string }[] {
  const byId = new Map(added.map(p => [p.id, p]))
  return added.flatMap(p => {
    const deps = closures[p.id]
    if (deps === undefined) return []
    try {
      assembleUi(builtin, [...deps.flatMap(d => byId.get(d) ?? []), p])
      return []
    } catch (e) {
      return [{ plugin: p.id, reason: causedText(problem("E326", { plugin: p.id }), e) }]
    }
  })
}

// プラグインの見た目を 1 つの表にする。見た目を結んでいないプラグイン・ビューの無い id・知らない id の差し替え・2 つの差し替えは error。
// 表に入れるコンポーネントと絵は、描くときに投げたらその所だけを止める物に包む（ui/plugin-view-boundary.tsx。画面の部品は印を出し、図の中の物と絵は何も描かず、ダイアログは閉じる）。
// ビルトインプラグインは builtin で渡した物（見た目の確かめ checks を持てる）、added は追加プラグイン
export function assembleUi(builtin: readonly Plugin[], added: readonly Plugin[] = []): UiCatalog {
  return buildUi([...builtin, ...added], new Set(builtin))
}

// インスタンス instance の見た目の台帳（ビルトインと追加プラグインを分けて組む）。表はインスタンスの plugins の配列ごとに覚え、同じ配列なら組み直さない
// （画面の入口と MatomezuProvider が同じインスタンスを渡す）
const assembled = new WeakMap<readonly Plugin[], UiCatalog>()
export function assembleUiOf(instance: { plugins: readonly Plugin[]; added: readonly Plugin[] }): UiCatalog {
  const known = assembled.get(instance.plugins)
  if (known) return known
  const added = new Set(instance.added)
  const ui = assembleUi(
    instance.plugins.filter(p => !added.has(p)),
    instance.plugins.filter(p => added.has(p)),
  )
  assembled.set(instance.plugins, ui)
  return ui
}

function buildUi(plugins: readonly Plugin[], builtin: ReadonlySet<Plugin>): UiCatalog {
  const isBuiltin = (p: Plugin) => builtin.has(p)
  const presentationViews = new Map<string, PresentationViewDef>()
  const presentationOwners = new Map<string, string>()
  const ownedPresentation = (v: PresentationViewDef, origin: ViewOrigin) => {
    presentationOwners.set(origin.id, origin.plugin)
    return guardPresentation(v, origin)
  }
  const items = new Map<string, ItemUi>()
  const connectors = new Map<string, ConnectorUi>()
  const settingViews = new Map<string, SettingUi>()
  const userSettingViews = new Map<string, UserSettingUi>()
  const dialogViews = new Map<string, AnyDialogView>()
  const widgets = new Map<string, AnyWidgetDef>()
  const commandIcons = new Map<string, ReactNode>()
  const commandIconLooks = new Map<string, IconLook>()
  const contextMenuRows = new Map<string, (target: never) => readonly ContextMenuRow[]>()
  const dialogContextMenus = new Map<string, readonly ContextMenuId[]>()
  const dialogSlots = new Map<string, readonly SlotId[]>()
  const toolIcons = new Map<string, ReactNode>()
  const pageTypeIcons = new Map<string, ReactNode>()
  const pageSettingsPanes = new Map<string, ComponentType<PageSettingsPaneProps>>()
  const newPagePanes = new Map<string, ComponentType<NewPagePaneProps>>()
  const binderTypeIcons = new Map<string, ReactNode>()
  const systemFolderIcons = new Map<string, ReactNode>()
  const enumValueIcons = new Map<string, EnumValueIcon>()
  const arrangeable = new Map<string, ArrangeableEntry>()
  const buttonMenus = new Set<string>()
  const pageMenus = new Set<string>()
  const uis = plugins.map(p => {
    const ui = (p as Partial<AnyPluginUi>).ui as LooseUi | undefined
    if (!ui) return fail("E203", { plugin: p.id })
    return { p, ui }
  })
  for (const { p, ui } of uis) {
    if (ui.checks !== undefined && !isBuiltin(p)) fail("E327", { plugin: p.id })
    const at = (kind: ViewKind, id: string): ViewOrigin => ({ plugin: p.id, kind, id })
    const need = <V>(
      kind: ViewKind,
      defs: readonly { id: string }[] | undefined,
      views: Record<string, V> | undefined,
      into: Map<string, V>,
      guard: (v: V, origin: ViewOrigin) => V,
    ) => {
      for (const d of defs ?? []) {
        const v = views?.[d.id]
        if (!v) return fail("E204", { plugin: p.id, kind, id: d.id })
        into.set(d.id, guard(v, at(kind, d.id)))
      }
    }
    need("presentation", p.presentations, ui.presentationViews, presentationViews, ownedPresentation)
    need(
      "item",
      p.items?.filter(i => i.kind === "shape"),
      ui.items,
      items,
      guardItem,
    )
    need(
      "connector",
      p.items?.filter(i => i.kind === "connector"),
      ui.connectors,
      connectors,
      guardConnector,
    )
    need("setting", p.settings, ui.settingViews, settingViews, (v, o) => ({ ...v, control: guardMarked(o, v.control) }))
    for (const d of p.userSettings ?? []) {
      const v = ui.userSettingViews?.[d.id]
      if (v) userSettingViews.set(d.id, { ...v, control: guardMarked(at("userSetting", d.id), v.control) })
    }
    need("dialog", p.dialogs, ui.dialogViews, dialogViews, guardDialog)
    for (const d of p.dialogs ?? []) {
      const menus = ui.dialogContextMenus?.[d.id]
      if (menus) dialogContextMenus.set(d.id, menus)
      const drawn = ui.dialogSlots?.[d.id]
      if (drawn) dialogSlots.set(d.id, drawn)
    }
    need("tool", p.tools, ui.toolIcons, toolIcons, (v, o) => guardNode(o, v))
    for (const [kind, defs] of [
      ["slot", ui.slots],
      ["menu", ui.menus],
      ["contextMenu", ui.contextMenus],
      ["pickerMenu", ui.pickerMenu ? [ui.pickerMenu] : []],
    ] as const)
      for (const d of defs ?? []) {
        if (!isOwnedBy(p.id, d.id)) fail("E301", { plugin: p.id, kind, id: d.id })
        if (arrangeable.has(d.id)) fail("E001", { kind, id: d.id })
        // 右プレスボタンの並びを名乗れるのはビルトインプラグインだけで、インスタンスに 1 つだけ
        if (kind === "pickerMenu" && !isBuiltin(p)) fail("E336", { plugin: p.id, id: d.id })
        const named = kind === "pickerMenu" ? [...arrangeable].find(([, e]) => e.kind === "pickerMenu") : undefined
        if (named) fail("E335", { plugin: p.id, id: d.id, other: named[0] })
        arrangeable.set(d.id, { kind, title: d.title, plugin: p.id, arrange: "arrange" in d ? d.arrange : "hide" })
        if ("kind" in d && d.kind === "button") buttonMenus.add(d.id)
        if ("kind" in d && d.kind === "page") pageMenus.add(d.id)
      }
    for (const c of p.commands ?? []) if (c.alwaysShown && !isBuiltin(p)) fail("E330", { plugin: p.id, id: c.id })
    for (const w of ui.widgets ?? []) {
      if (!isOwnedBy(p.id, w.id)) fail("E301", { plugin: p.id, kind: "widget", id: w.id })
      if (w.alwaysShown && !isBuiltin(p)) fail("E330", { plugin: p.id, id: w.id })
      if (w.visitorsOnly && !isBuiltin(p)) fail("E332", { plugin: p.id, id: w.id })
      if (w.forKind !== undefined && !isOwnedBy(p.id, w.forKind))
        fail("E312", { plugin: p.id, id: w.id, kind: w.forKind })
      if (widgets.has(w.id)) fail("E001", { kind: "widget", id: w.id })
      widgets.set(w.id, { ...w, view: guardMarked(at("widget", w.id), w.view) })
    }
    const own = new Set((p.commands ?? []).map(c => c.id))
    for (const [id, icon] of Object.entries(ui.commandIcons ?? {})) {
      if (!own.has(id)) fail("E307", { plugin: p.id, command: id })
      commandIcons.set(id, guardNode(at("commandIcon", id), icon))
    }
    for (const [id, look] of Object.entries(ui.commandIconLooks ?? {})) {
      if (!own.has(id)) fail("E307", { plugin: p.id, command: id })
      commandIconLooks.set(id, look)
    }
    for (const [id, rows] of Object.entries(ui.contextMenuRows ?? {})) {
      if (!isOwnedBy(p.id, id)) fail("E315", { plugin: p.id, id })
      contextMenuRows.set(id, rows)
    }
    const ownTypes = new Set((p.pageTypes ?? []).map(t => t.id))
    for (const [id, icon] of Object.entries(ui.pageTypeIcons ?? {})) {
      if (!ownTypes.has(id)) fail("E313", { plugin: p.id, id })
      pageTypeIcons.set(id, guardNode(at("pageTypeIcon", id), icon))
    }
    for (const [id, pane] of Object.entries(ui.pageSettingsPanes ?? {})) {
      if (!ownTypes.has(id)) fail("E334", { plugin: p.id, id })
      pageSettingsPanes.set(id, guardMarked(at("pageSettingsPane", id), pane))
    }
    for (const [id, pane] of Object.entries(ui.newPagePanes ?? {})) {
      if (!ownTypes.has(id)) fail("E341", { plugin: p.id, id })
      if ((p.pageTypes ?? []).find(t => t.id === id)?.dialogs?.add !== undefined) fail("E342", { plugin: p.id, id })
      newPagePanes.set(id, guardMarked(at("newPagePane", id), pane))
    }
    for (const [id, icon] of Object.entries(ui.binderTypeIcons ?? {})) {
      if (!ownTypes.has(id)) fail("E322", { plugin: p.id, id })
      binderTypeIcons.set(id, guardNode(at("binderTypeIcon", id), icon))
    }
    const ownFolders = new Set((p.systemFolders ?? []).map(f => f.id))
    for (const [id, icon] of Object.entries(ui.systemFolderIcons ?? {})) {
      if (!ownFolders.has(id)) fail("E321", { plugin: p.id, id })
      systemFolderIcons.set(id, guardNode(at("systemFolderIcon", id), icon))
    }
    const ownValues = new Set((p.enumValues ?? []).map(v => v.id))
    for (const [id, icon] of Object.entries(ui.enumValueIcons ?? {})) {
      if (!ownValues.has(id)) fail("E314", { plugin: p.id, id })
      enumValueIcons.set(id, guardEnumValueIcon(icon, at("enumValueIcon", id)))
    }
  }
  const overridden = new Set<string>()
  for (const { p, ui } of uis)
    for (const [kind, views, into, guard] of [
      ["presentation", ui.overrides?.presentationViews, presentationViews, ownedPresentation],
      ["dialog", ui.overrides?.dialogViews, dialogViews, guardDialog],
    ] as const)
      for (const [id, view] of Object.entries(views ?? {})) {
        if (!into.has(id)) fail("E205", { plugin: p.id, kind, id })
        if (overridden.has(`${kind}:${id}`)) fail("E206", { plugin: p.id, kind, id })
        overridden.add(`${kind}:${id}`)
        ;(into as Map<string, unknown>).set(
          id,
          (guard as (v: unknown, o: ViewOrigin) => unknown)(view, { plugin: p.id, kind, id }),
        )
      }
  for (const { p, ui } of uis)
    for (const [id, view] of Object.entries(ui.overrides?.widgets ?? {})) {
      const w = widgets.get(id)
      if (!w) fail("E205", { plugin: p.id, kind: "widget", id })
      if (overridden.has(`widget:${id}`)) fail("E206", { plugin: p.id, kind: "widget", id })
      overridden.add(`widget:${id}`)
      widgets.set(id, { ...w, view: guardMarked({ plugin: p.id, kind: "widget", id }, view) })
    }
  // 並べ替え・隠せるスロットに置けるのに名前の無いウィジェットは、ビルトインプラグインの物なら E331。
  // 追加プラグインの物は置いて W046（前に入れた追加プラグインを、matomezu の版を上げても開けるように。パーツポジションの画面は、行の名前をプラグインの名前にする）
  const warnings: Warning[] = []
  const byId = new Map(plugins.map(p => [p.id, p]))
  for (const w of widgets.values()) {
    const slot = w.slots.find(s => arrangeable.get(s)?.kind === "slot")
    if (slot === undefined || w.title !== undefined || w.visitorsOnly) continue
    const owner = byId.get(splitId(w.id).owner ?? "")
    if (!owner || isBuiltin(owner)) fail("E331", { plugin: splitId(w.id).owner ?? "", id: w.id, slot })
    warnings.push(warning("W046", owner.id, { widget: w.id, slot }))
  }
  const built: UiCatalog = {
    presentationViews,
    presentationOwners,
    items,
    connectors,
    settingViews,
    userSettingViews,
    dialogViews,
    widgets,
    commandIcons,
    commandIconLooks,
    toolIcons,
    pageTypeIcons,
    pageSettingsPanes,
    newPagePanes,
    binderTypeIcons,
    systemFolderIcons,
    enumValueIcons,
    contextMenuRows,
    dialogContextMenus,
    dialogSlots,
    arrangeable,
    buttonMenus,
    pageMenus,
    warnings,
  }
  // ビルトインプラグインの見た目の台帳アセンブルのときの確かめ
  const problems = uis.flatMap(({ p, ui }) =>
    isBuiltin(p) ? (ui.checks ?? []).flatMap(check => check(plugins, built)) : [],
  )
  if (problems.length > 0) throw matomezuError(problem("E016", { count: problems.length }), problems)
  return built
}

const guardPresentation = (v: PresentationViewDef, origin: ViewOrigin): PresentationViewDef => ({
  ...v,
  view: guardMarked(origin, v.view),
})
const guardItem = (v: ItemUi, origin: ViewOrigin): ItemUi => ({
  ...v,
  view: guardView(origin, v.view),
  icon: guardNode({ ...origin, kind: "itemIcon" }, v.icon),
})
// つなぐもののビューは形の並び（children）を包むので、止めたら形の並びだけを描く
const guardConnector = (v: ConnectorUi, origin: ViewOrigin): ConnectorUi => ({
  ...v,
  view: guardView(origin, v.view, props => props.children),
  ...(v.overlay ? { overlay: guardView({ ...origin, kind: "connectorOverlay" }, v.overlay) } : {}),
})
const guardEnumValueIcon = (icon: EnumValueIcon, origin: ViewOrigin): EnumValueIcon =>
  opensAndCloses(icon)
    ? { closed: guardNode(origin, icon.closed), open: guardNode(origin, icon.open) }
    : guardNode(origin, icon)
const guardDialog = (v: AnyDialogView, origin: ViewOrigin): AnyDialogView =>
  guardView(origin, v, props => createElement(OnStopped, { run: props.onClose }))
