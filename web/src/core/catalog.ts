import type { ConnectorData, ShapeData } from "./def/item"

// 定義の種類ごとの id と定義の型を、プラグインが書き足す所（空の interface は、書き足しを受けるためのもの。type にすると書き足せない）。定義・コマンド・ダイアログ・ウィジェットなどを足すプラグインは、自分の足す id と定義の型（typeof 定義）を、ここに declare module で書き足す。
// ビルトインプラグインも追加プラグインも同じ口を使う（追加プラグインからは matomezu/catalog の名前で、このファイルを指す）。ここから id の型・ブックの型・アクションの引数の型などが決まる。
// 書き足しは、このファイルに向ける。このファイルを読み直して出す別のファイルに向けると、ほかの書き足しと合わさらない。
// 書き足した id と、インスタンスに渡した定義の id がそろっているかは、createMatomezu の型が確かめる
export interface PageTypeTable {}
export interface ControlCenterTable {}
export interface ItemTable {}
export interface ActionTable {}
export interface ThemeTable {}
export interface PaperTable {}
export interface TextColorTable {}
export interface SkinTable {}
export interface SettingTable {}
export interface UserSettingTable {}
export interface PresentationTable {}
export interface ToolTable {}
export interface ToolSetTable {}
export interface PermissionTable {}
export interface AnnotationTable {}
export interface SystemFolderTable {} // システムフォルダの定義の id → 定義
export interface BackyardTable {} // バックヤードの定義の id → 定義
export interface MailTable {} // 郵便の種類の id → 定義
export interface SubjectTable {} // 対象の定義（レコードの種類）の id → 定義
export interface ScreenTable {} // スクリーンの定義の id → 定義
export interface ScreenArrangementTable {} // スクリーンアレンジメントの定義の id → 定義
export interface EnumTable {} // 列挙の宣言の id → 定義（EnumDef）。列挙を宣言するプラグインが書き足す
export interface EnumValueTable {} // 列挙の値の id → 定義（EnumValueDef）
export interface MessageTable {} // 文言の鍵 → 訳
export interface CommandTable {}
export interface DialogTable {}

// タイプが選んだアイテムに渡す指定: アイテムの id → 指定の形。アイテムを作ったプラグインが自分のアイテムの指定の形を書き足し、
// 自分の処理で読む（土台は意味を知らない）
export interface ItemOptionTable {}

// アイテムのケイパビリティ → true。土台は connectable（つなげる形の種類を自分で決めない（connects の無い）つなぐものでつなげる）・resizable（大きさを変えられる）・nests（子の形の並び shapes を持てる）。
// プラグインは自分の id を頭に付けたケイパビリティを書き足し、自分の処理で読む（土台は意味を知らない）
export interface CapabilityTable {
  connectable: true
  resizable: true
  nests: true
}

// テーマタイプ（テーマがどのページのタイプ向けか）の id → true。土台は意味を知らない。base が図（@matomezu/base:diagram）と文書（@matomezu/base:document）を書き足す。
// プラグインは自分の id を頭に付けたテーマタイプを書き足せる。テーマとページのタイプがテーマタイプを書くのは、base が書き足した拡張ポイント（plugins/base/book-look/theme-types.ts）
export interface ThemeTypeTable {}

// 土台のキーの範囲（キーバインドが効く所）: global（ダイアログも右クリックのメニューも右プレスメニューも開いていないとき、ステージに結び付かない画面全体のキー）・stage（カレントのステージ）・
// dialog・menu（開いている右クリックのメニュー）・picker（開いている右プレスメニュー）。題名は土台が持つ（store/keys.ts）
export type BaseKeyScope = "global" | "stage" | "dialog" | "menu" | "picker" | "screen" | "text"
// プラグインのキーの範囲の id → 定義（KeyScopeDef）。プラグインは自分の id を頭に付けた範囲を定義して書き足し、自分のウィジェットの要素に data-key-scope で名乗らせる
export interface KeyScopeTable {}
// プラグイン状態の id → 定義（PluginStateDef）。プラグインは自分の id を頭に付けて宣言し、書き足す
export interface PluginStateTable {}
// 書庫アピアランスの id → 定義（LibraryAppearanceDef）。プラグインは自分の id を頭に付けて定義し、書き足す
export interface LibraryAppearanceTable {}

// 画面の UI マッピングの分。スロットは「id → そこに置くウィジェットが受け取る値」。スロットを描くウィジェットを持つプラグインが、そのスロットを書き足す
export interface SlotTable {
  root: Record<string, never> // 画面の根（土台が描くスロット）
  stopped: { plugin: string } // プラグインの描く物が描くときに投げて止めた所の印（土台が描くスロット。plugin は止めた物を出したプラグインの id）
}
export interface WidgetTable {}
export interface MenuTable {} // メニューの id → true
// 右クリックのメニューの id → 受け取る物（右クリックされた物。項目のコマンドに引数として渡す。何も受け取らなければ Record<string, never>）
export interface ContextMenuTable {}

// 定義の種類: プラグインが持てる定義のフィールドの名前 → その種類が入る台帳（core 台帳か store 台帳）と、error の文に使う名前。
// 種類を足すときは、ここに 1 行と、下の PartTables に id の表を足し、定義の型をその台帳のクレートから PartDefTable に書き足す（core の種類は core/core-catalog.ts、store の種類は store/plugin.ts）
export const PARTS = {
  pageTypes: { catalog: "core", label: "pageType" },
  controlCenters: { catalog: "core", label: "controlCenter" },
  items: { catalog: "core", label: "item" },
  actions: { catalog: "core", label: "action" },
  settings: { catalog: "core", label: "setting" },
  userSettings: { catalog: "core", label: "userSetting" },
  presentations: { catalog: "core", label: "presentation" },
  tools: { catalog: "core", label: "tool" },
  toolSets: { catalog: "core", label: "toolSet" },
  permissions: { catalog: "core", label: "permission" },
  annotations: { catalog: "core", label: "annotation" },
  systemFolders: { catalog: "core", label: "systemFolder" },
  backyards: { catalog: "core", label: "backyard" },
  mails: { catalog: "core", label: "mail" },
  subjects: { catalog: "core", label: "subject" },
  screens: { catalog: "core", label: "screen" },
  screenArrangements: { catalog: "core", label: "screenArrangement" },
  enums: { catalog: "core", label: "enum" },
  enumValues: { catalog: "core", label: "enumValue" },
  themes: { catalog: "core", label: "theme" },
  papers: { catalog: "core", label: "paper" },
  textColors: { catalog: "core", label: "textColor" },
  skins: { catalog: "core", label: "skin" },
  commands: { catalog: "store", label: "command" },
  dialogs: { catalog: "store", label: "dialog" },
  keyScopes: { catalog: "store", label: "keyScope" },
  pluginStates: { catalog: "store", label: "pluginState" },
  libraryAppearances: { catalog: "store", label: "libraryAppearance" },
} as const
export type Part = keyof typeof PARTS
export type CorePart = { [K in Part]: (typeof PARTS)[K]["catalog"] extends "core" ? K : never }[Part]
export type StorePart = Exclude<Part, CorePart>
export const partsOf = <S extends "core" | "store">(name: S) =>
  (Object.keys(PARTS) as Part[]).filter(k => PARTS[k].catalog === name) as (S extends "core" ? CorePart : StorePart)[]

// 種類ごとの id の表（PARTS と同じ種類を並べる。足りなければ、種類ごとに引く所 PartTables[Part] が型の誤りになる）
export interface PartTables {
  pageTypes: PageTypeTable
  controlCenters: ControlCenterTable
  items: ItemTable
  actions: ActionTable
  settings: SettingTable
  userSettings: UserSettingTable
  presentations: PresentationTable
  tools: ToolTable
  toolSets: ToolSetTable
  permissions: PermissionTable
  annotations: AnnotationTable
  systemFolders: SystemFolderTable
  backyards: BackyardTable
  mails: MailTable
  subjects: SubjectTable
  screens: ScreenTable
  screenArrangements: ScreenArrangementTable
  enums: EnumTable
  enumValues: EnumValueTable
  themes: ThemeTable
  papers: PaperTable
  textColors: TextColorTable
  skins: SkinTable
  commands: CommandTable
  dialogs: DialogTable
  keyScopes: KeyScopeTable
  pluginStates: PluginStateTable
  libraryAppearances: LibraryAppearanceTable
}
// 種類ごとの定義の型。その台帳のクレートが書き足す（ここは空。書き足し忘れは、種類ごとに引く所 PartDefTable[Part] が型の誤りになる）
export interface PartDefTable {}

export type PageTypeId = keyof PageTypeTable & string
export type ControlCenterId = keyof ControlCenterTable & string
export type ItemId = keyof ItemTable & string
export type ActionId = keyof ActionTable & string
export type ThemeId = keyof ThemeTable & string
export type PaperId = keyof PaperTable & string
export type TextColorId = keyof TextColorTable & string
export type SkinId = keyof SkinTable & string
export type SettingId = keyof SettingTable & string
export type UserSettingId = keyof UserSettingTable & string
export type AnnotationId = keyof AnnotationTable & string
export type SystemFolderId = keyof SystemFolderTable & string
export type BackyardId = keyof BackyardTable & string
export type MailId = keyof MailTable & string
export type SubjectId = keyof SubjectTable & string
export type ScreenId = keyof ScreenTable & string
export type ScreenArrangementId = keyof ScreenArrangementTable & string
export type EnumId = keyof EnumTable & string
export type PresentationId = keyof PresentationTable & string
export type ToolId = keyof ToolTable & string
export type ToolSetId = keyof ToolSetTable & string
export type PermissionId = keyof PermissionTable & string
export type MessageKey = keyof MessageTable & string
export type CommandId = keyof CommandTable & string
export type KeyScopeId = BaseKeyScope | (keyof KeyScopeTable & string)
export type PluginStateId = keyof PluginStateTable & string
export type LibraryAppearanceId = keyof LibraryAppearanceTable & string
export type DialogId = keyof DialogTable & string
// スクリーンとスクリーンアレンジメントの定義の id は、それだけで同じ名前のスロットになる（何も受け取らない。SlotTable に書かなくてよい）
export type SlotId = (keyof SlotTable | ScreenId | ScreenArrangementId) & string
export type WidgetId = keyof WidgetTable & string
export type MenuId = keyof MenuTable & string
export type ContextMenuId = keyof ContextMenuTable & string
export type SlotProps<S extends SlotId> = S extends keyof SlotTable ? SlotTable[S] : Record<string, never>

// 定義オブジェクトの拡張ポイント: 定義の表のどの型も、種類ごとの拡張ポイントを 1 つ含む（関数 1 つの物を除く。ここは空）。
// 土台の定義オブジェクトの型に書くのは土台が読むフィールド・メソッドだけで、ほかのプラグインが読むものは、読む側のプラグインが
// ここに declare module で書き足す（base も追加プラグインも。追加プラグインからは matomezu/catalog）。定義を書くプラグインは、書き足されたものを
// 自分の定義オブジェクトに書く（型が効く）。base は短い名前、base 以外は "<プラグインの id>:<名前>"（例 "@foo/pdf:draw"）で書き足す
export interface PageTypeExtras {}
// 形とつなぐものの拡張ポイントは、書き足すメソッドが置いたデータの型 D を使えるように型引数を持つ（書き足すときも同じ型引数で書く）。
// dataOf は D を拡張ポイントに結ぶためだけの型の印で、値は持たない
declare const dataOf: unique symbol
export interface ShapeItemExtras<D extends ShapeData = ShapeData> {
  readonly [dataOf]?: D
}
export interface ConnectorItemExtras<D extends ConnectorData = ConnectorData> {
  readonly [dataOf]?: D
}
export interface ActionExtras {}
export interface ThemeExtras {}
export interface TokenExtras {}
export interface PaperExtras {}
export interface TextColorExtras {}
export interface SkinExtras {}
export interface SettingExtras {}
export interface PresentationExtras {}
export interface ToolExtras {}
export interface ToolSetExtras {}
export interface PermissionExtras {}
export interface AnnotationExtras {}
export interface SystemFolderExtras {}
export interface BackyardExtras {}
export interface MailExtras {}
export interface SubjectExtras {}
// スクリーンの拡張ポイントは、書き足すフィールドが開くときに渡す値（props を通した物）の型 P を使えるように型引数を持つ（propsOf は P を結ぶためだけの型の印）
declare const propsOf: unique symbol
export interface ScreenExtras<P = unknown> {
  readonly [propsOf]?: P
}
export interface ScreenArrangementExtras {}
export interface EnumExtras {}
export interface EnumValueExtras {}
export interface ControlCenterExtras {}
export interface MessageSetExtras {}
export interface LanguagePackExtras {}
export interface CommandExtras {}
// ダイアログの拡張ポイントは、書き足すフィールドが開くときに渡す値の型 A を使えるように型引数を持つ（argsOf は A を結ぶためだけの型の印）
declare const argsOf: unique symbol
export interface DialogExtras<A = undefined> {
  readonly [argsOf]?: A
}
export interface KeyExtras {}
export interface KeyScopeExtras {}
export interface PluginStateExtras {}
export interface LibraryAppearanceExtras {}
export interface WidgetExtras {}
export interface LayoutExtras {}
export interface PresentationViewExtras {}
export interface NormalizeStepExtras {}
export interface FollowStepExtras {}
