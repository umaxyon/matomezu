// プラグインの定義の関数の組（pluginKit）: プラグインは自分の物を短い名前で書き、この組が頭（プラグインの id と :）を付けて返す。
// 返した定義の id は本当の id（型も）で、自分の物はそれか kit.name(名前) で名指す。ほかのプラグインの物は本当の id で書く。
// 頭を付けるのは、定義の id・名前（title。自分の文言の短い鍵）・宣言するテーマキーの id・テーマが上書きする自分のテーマキーだけ
import type { ActionId, DialogExtras, MessageKey } from "../core/catalog"
import type { ActionAttach, ActionDef, ActionTarget, OnContainer, ScopeRequired } from "../core/def/action"
import type { AnnotationDef } from "../core/def/annotation"
import type { BackyardDef } from "../core/def/backyard"
import type { ControlCenterDef } from "../core/def/control-center"
import type { EnumDataOf, EnumDef, EnumValueDef } from "../core/def/enum"
import type { ConnectorDataOf, ConnectorItemDef, ShapeDataOf, ShapeItemDef } from "../core/def/item"
import type { LibraryAppearanceDef } from "../core/def/library-appearance"
import type { MailDef } from "../core/def/mail"
import type { ItemPick, PageTypeDef } from "../core/def/page-type"
import type { PaperDef } from "../core/def/paper"
import type { PermissionDef } from "../core/def/permission"
import type { PluginStateAddress, PluginStateDef, PluginStateSchema, PluginStateScope } from "../core/def/plugin-state"
import type { PresentationDef } from "../core/def/presentation"
import type { ScreenArrangementDef } from "../core/def/screen-arrangement"
import type { ScreenDef } from "../core/def/screen-def"
import type { DefaultedSettingDef, SettingDef, SettingHolder } from "../core/def/setting"
import type { SkinDef } from "../core/def/skin"
import type { FieldOf, HeldLater, KeysOfTypes, RecordKeyDef, SubjectDef } from "../core/def/subject"
import type { SystemFolderDef } from "../core/def/system-folder"
import type { TextColorDef } from "../core/def/text-color"
import type { ThemeDef, TokenDef } from "../core/def/theme"
import type { ToolDef, ToolSetDef } from "../core/def/tool"
import type { LanguagePackDef, MessageMap } from "../core/i18n/messages"
import { type Owned, owned } from "../core/names"
import {
  type CommandPlace,
  defineCommand,
  type OnScreen,
  type OnScreenInput,
  type ScreenCommandDef,
  type ScreenPerforms,
  type ScreenPerformsWith,
  type StageCommandDef,
  type StageCommandInput,
} from "./commands/def"
import type { DialogDef } from "./dialogs"
import type { KeyDef, KeyScopeCommandsFrom, KeyScopeDef } from "./keys"
import type { PluginParts } from "./plugin"

// 頭を付けた文言の表
export type OwnedMessages<P extends string, M> = { readonly [K in keyof M & string as Owned<P, K>]: M[K] }
// 名前（title）を自分の文言の短い鍵で書いた定義と、頭を付けた定義
type Titled<D, K extends string> = Omit<D, "id" | "title"> & { title: K }
type Placed<D, Id extends string> = Omit<D, "id" | "title"> & { id: Id; title: MessageKey }
type ShapeProps = ShapeItemDef["props"]

// 設定の項目の定義の、持つ所（holder を書いた定義はその値、書かない定義は持たない）
type Held<H> = H extends SettingHolder ? { holder: H } : { holder?: never }

// 定義の関数の組。返す型は書いておく（文言の表を通して、この組の型が自分を参照するため）
// 画面の場所に入れないプラグイン状態の宣言を作る関数（既定 default を持てば、値が無いときにそれを読む）
interface DefinePluginStateOf<P extends string, S> {
  <const Id extends string, const Sc extends PluginStateScope>(
    def: Omit<PluginStateDef<S>, "id" | "scope" | "address" | "schema" | "default"> & { id: Id; scope: Sc; default: S },
  ): PluginStateDef<S> & { id: Owned<P, Id>; scope: Sc; address: "none"; default: S }
  <const Id extends string, const Sc extends PluginStateScope>(
    def: Omit<PluginStateDef<S>, "id" | "scope" | "address" | "schema" | "default"> & { id: Id; scope: Sc },
  ): PluginStateDef<S> & { id: Owned<P, Id>; scope: Sc; address: "none" }
}

// プラグインの kit。in out・out は、型の確かめに測らせず書いておく（測ると全部のアクションの型を引き、kit から作った定義の型がそこから自分を参照する）。
// in out なので、P を string にした kit では受けられない。どのプラグインの kit も受ける所は、要るメンバーだけの型で受ける（ui/at-hooks.ts の Owner）
export interface PluginKit<in out P extends string, out M extends MessageMap> {
  id: P // プラグインの id
  messages: OwnedMessages<P, M> // 頭を付けた文言（core/catalog.ts の MessageTable に書き足す）
  name<const N extends string>(name: N): Owned<P, N> // 自分の名前の本当の id
  message<const K extends keyof M & string>(key: K): Owned<P, K> // 自分の文言の本当の鍵

  // プラグインの束（id と、頭を付けた文言の組を足す。文言の組の id は「プラグインの id:messages」）
  // title と description は、自分の文言の短い鍵（プラグインの名前と概要。設定の「プラグイン」に出る）
  plugin<const D extends Omit<PluginParts, "messages"> & { title?: keyof M & string; description?: keyof M & string }>(
    parts: D,
  ): Omit<D, "title" | "description"> & {
    id: P
    messages: { id: Owned<P, "messages">; messages: OwnedMessages<P, M> }
    title?: MessageKey
    description?: MessageKey
  }

  defineShape<
    const Id extends string,
    Pr extends ShapeProps,
    const C extends Readonly<Record<string, ShapeProps>> = Record<never, never>,
    const G extends { add?: string; edit?: string } = Record<never, never>,
    // ケイパビリティは並びの型のまま残す（ページの型が、タイプのケイパビリティの印をこの並びで引く）
    const Cap extends ShapeItemDef["capabilities"] = ShapeItemDef["capabilities"],
  >(
    def: Omit<
      ShapeItemDef<ShapeDataOf<Pr, C>, keyof M & string>,
      "id" | "props" | "content" | "kind" | "dialogs" | "capabilities"
    > & {
      id: Id
      kind: "shape"
      capabilities: Cap
      props: Pr
      content?: C
      dialogs?: G
    },
  ): Omit<ShapeItemDef<ShapeDataOf<Pr, C>>, "id" | "content" | "dialogs" | "capabilities"> & {
    id: Owned<P, Id>
    kind: "shape"
    capabilities: Cap
    props: Pr
    content?: C
    dialogs?: G
  }

  defineConnector<const Id extends string, Pr extends ShapeProps>(
    def: Omit<ConnectorItemDef<ConnectorDataOf<Pr>, keyof M & string>, "id" | "props" | "kind"> & {
      id: Id
      kind: "connector"
      props: Pr
    },
  ): Omit<ConnectorItemDef<ConnectorDataOf<Pr>>, "id"> & { id: Owned<P, Id>; kind: "connector"; props: Pr }

  defineAction<
    const Id extends string,
    T extends ActionTarget,
    A,
    R,
    I,
    const At extends ActionAttach | undefined = undefined,
    const Sc = unknown,
    const Tk = unknown,
  >(
    def: ActionDef<T, A, R, I, keyof M & string, At, Sc, Tk> & { id: Id } & ScopeRequired<T, A> & {
        permissionScope?: Sc
        takesBook?: Tk
      },
  ): Omit<ActionDef<T, A, R, I, MessageKey, At, Sc, Tk>, "id"> & { id: Owned<P, Id> } & OnContainer<Sc>

  // 既定を持つ項目は、読むとき（settingValue）に必ず値があると分かるように、default を持つ形で返す
  // 設定の項目。holder（"page" か "outermost"）を書いた定義はページ・ブックの項目、書かない定義は利用者の設定の項目（型に holder が残り、読む関数が合う項目だけを受ける）
  defineSetting<
    const Id extends string,
    S extends SettingDef["schema"],
    const H extends SettingHolder | undefined = undefined,
  >(
    def: Omit<DefaultedSettingDef<S, keyof M & string>, "holder"> & { id: Id; holder?: H },
  ): Omit<DefaultedSettingDef<S>, "id" | "holder"> & { id: Owned<P, Id> } & Held<H>
  defineSetting<
    const Id extends string,
    S extends SettingDef["schema"],
    const H extends SettingHolder | undefined = undefined,
  >(
    def: Omit<SettingDef<S, keyof M & string>, "holder"> & { id: Id; holder?: H },
  ): Omit<SettingDef<S>, "id" | "holder"> & { id: Owned<P, Id> } & Held<H>

  definePresentation<const Id extends string>(
    def: Omit<PresentationDef, "id"> & { id: Id },
  ): PresentationDef & { id: Owned<P, Id> }

  defineTool<const Id extends string, const T extends Titled<ToolDef, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  // 道具の組: tools はほかのプラグインの道具も並べられるので、本当の id で書く。places（置く道具）は tools のどれか
  defineToolSet<const Id extends string, const T extends readonly string[]>(def: {
    id: Id
    tools: T
    places?: T[number]
  }): ToolSetDef & { id: Owned<P, Id>; tools: T }

  definePermission<const Id extends string, const T extends Titled<PermissionDef, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  defineAnnotation<const Id extends string, Pr extends AnnotationDef["props"]>(
    def: AnnotationDef<Pr, keyof M & string> & { id: Id },
  ): Omit<AnnotationDef<Pr>, "id"> & { id: Owned<P, Id> }

  defineSystemFolder<const Id extends string>(
    def: SystemFolderDef<keyof M & string> & { id: Id },
  ): Omit<SystemFolderDef, "id"> & { id: Owned<P, Id> }

  defineBackyard<const Id extends string>(def: BackyardDef & { id: Id }): Omit<BackyardDef, "id"> & { id: Owned<P, Id> }

  defineMail<const Id extends string, Pr extends MailDef["props"]>(
    def: MailDef<Pr, keyof M & string> & { id: Id },
  ): Omit<MailDef<Pr>, "id"> & { id: Owned<P, Id> }

  // 対象の定義（アクションの対象の種類。レコード 1 件の形を record に書く）
  // 後読みフィールド（heldLater）の名前も残す（useRecord などが返す型から外れる）
  // 索引キー（keys）は、書いたとおりの名前と値の型（text か number）で残す（条件・並び・ctx.keys の型が、そこから決まる）
  defineSubject<
    const Id extends string,
    R extends SubjectDef["record"],
    const Kt extends Readonly<Record<string, RecordKeyDef["type"]>> = Record<never, never>,
    const Later extends FieldOf<R> = never,
  >(
    def: Omit<SubjectDef<R, keyof M & string, KeysOfTypes<Kt, R>>, "keys" | "heldLater"> & {
      id: Id
      keys?: KeysOfTypes<Kt, R>
      heldLater?: { readonly fields: readonly Later[]; readonly onlyWith?: FieldOf<R> }
    },
  ): Omit<SubjectDef<R, MessageKey, KeysOfTypes<Kt, R>>, "id" | "heldLater"> & {
    id: Owned<P, Id>
  } & ([Later] extends [never] ? unknown : { heldLater: HeldLater<Later> })

  // スクリーンの定義（窓が見せる画面 1 枚の種類。開くときに渡す値の形を props に書く）
  defineScreen<const Id extends string, Pr extends ScreenDef["props"]>(
    def: ScreenDef<Pr, keyof M & string> & { id: Id },
  ): Omit<ScreenDef<Pr>, "id"> & { id: Owned<P, Id> }

  // スクリーンアレンジメントの定義（窓の、開いているスクリーンの見せ方。見えているスクリーンを shown が答える）
  defineScreenArrangement<const Id extends string, V = unknown>(
    def: ScreenArrangementDef<keyof M & string, V> & { id: Id },
  ): Omit<ScreenArrangementDef<MessageKey, V>, "id"> & { id: Owned<P, Id> }

  // 列挙の宣言（値の組。値が持つフィールドの形を value に書く）と、列挙の値（宣言した列挙 enum に足す。data は宣言の value の形）
  defineEnum<const Id extends string, V extends EnumDef["value"]>(
    def: EnumDef<V, keyof M & string> & { id: Id },
  ): Omit<EnumDef<V>, "id"> & { id: Owned<P, Id> }
  defineEnumValue<const Id extends string, const E extends string>(
    def: EnumValueDef<E, EnumDataOf<E>, keyof M & string> & { id: Id },
  ): Omit<EnumValueDef<E>, "id"> & { id: Owned<P, Id> }

  // ページのタイプ: ページのデータの type は、ここで頭を付けた本当の id
  definePageType<const Id extends string, const T extends Titled<PageTypeDef<ItemPick>, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  // コントロールセンター（ブックでない、利用者に 1 つの入口。core/def/control-center.ts）
  defineControlCenter<const Id extends string, const T extends Omit<ControlCenterDef, "id">>(
    def: T & { id: Id },
  ): Omit<T, "id"> & { id: Owned<P, Id> }

  // テーマ: tokens の鍵のうち : の無いものは自分のテーマキー
  defineTheme<const Id extends string, const T extends Titled<ThemeDef, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  definePaper<const Id extends string, const T extends Titled<PaperDef, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  defineTextColor<const Id extends string, const T extends Titled<TextColorDef, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  defineSkin<const Id extends string, const T extends Titled<SkinDef, keyof M & string>>(
    def: T & { id: Id },
  ): Placed<T, Owned<P, Id>>

  // run の 3 つ目の引数の型から A を決める（defineCommand と同じく、run は when より前に書く）。
  // 2 つ目の引数 onScreen は、スクリーンで呼ばれたときの定義（defineCommand と同じ）
  defineCommand<const Id extends string, A = undefined, const Ps extends readonly ActionId[] | undefined = undefined>(
    def: StageCommandInput<Id, A, Ps, keyof M & string>,
    onScreen: OnScreenInput<A, Ps>,
  ): Omit<StageCommandDef<A>, "id" | "onScreen"> & { id: Owned<P, Id>; onScreen: OnScreen<A> }
  defineCommand<const Id extends string, A = undefined, const Ps extends readonly ActionId[] | undefined = undefined>(
    def: StageCommandInput<Id, A, Ps, keyof M & string>,
  ): Omit<StageCommandDef<A>, "id" | "onScreen"> & { id: Owned<P, Id>; onScreen?: undefined }

  // スクリーンから呼ぶコマンド（ステージを持たないスクリーンからも呼べる。ステージとブックは受け取らず、ブック・ページ・アノテーションが対象のアクションは行わない）
  defineScreenCommand<
    const Id extends string,
    A = undefined,
    const Ps extends readonly ActionId[] | undefined = undefined,
  >(
    def: Omit<ScreenCommandDef<A, keyof M & string>, "permissionScope" | "from" | "performs" | "performsWith"> & {
      id: Id
      performs?: Ps & ScreenPerforms<Ps>
      place?: CommandPlace<NoInfer<A>>
    } & ScreenPerformsWith<Ps, A>,
  ): Omit<ScreenCommandDef<A>, "id"> & { id: Owned<P, Id> }

  defineDialog<const Id extends string>(
    def: { id: Id; title: keyof M & string } & DialogExtras,
  ): DialogDef & { id: Owned<P, Id> }

  // キーの範囲（title は自分の文言の短い鍵）
  defineKeyScope<const Id extends string, const F extends KeyScopeCommandsFrom>(
    def: Omit<KeyScopeDef, "id" | "title" | "commandsFrom"> & { id: Id; title: keyof M & string; commandsFrom: F },
  ): KeyScopeDef & { id: Owned<P, Id>; commandsFrom: F }

  // プラグイン状態の宣言（プラグインが画面の中で持つ状態。id は頭が付く）。address が push か replace なら、値を画面の場所（URL）に入れ、読み直しても戻す。値の形 schema を持つ。
  // 既定 default を持てば、値が無いときにそれを読む（持たなければ NO_STATE を読む）
  definePluginState<
    const Id extends string,
    S,
    const Sc extends PluginStateScope,
    const Ad extends Exclude<PluginStateAddress, "none">,
  >(
    def: Omit<PluginStateDef<S>, "id" | "scope" | "address" | "schema" | "default"> & {
      id: Id
      scope: Sc
      address: Ad
      schema: PluginStateSchema<S>
      default: NoInfer<S>
    },
  ): PluginStateDef<S> & { id: Owned<P, Id>; scope: Sc; address: Ad; default: S }
  definePluginState<
    const Id extends string,
    S,
    const Sc extends PluginStateScope,
    const Ad extends Exclude<PluginStateAddress, "none">,
  >(
    def: Omit<PluginStateDef<S>, "id" | "scope" | "address" | "schema" | "default"> & {
      id: Id
      scope: Sc
      address: Ad
      schema: PluginStateSchema<S>
    },
  ): PluginStateDef<S> & { id: Owned<P, Id>; scope: Sc; address: Ad }

  // 書庫アピアランスの定義（スクリーンの中で書庫を見せる所の種類。見せているフォルダを shownFolders が答える）
  defineLibraryAppearance<const Id extends string>(
    def: LibraryAppearanceDef & { id: Id },
  ): Omit<LibraryAppearanceDef, "id"> & { id: Owned<P, Id> }

  // 画面の場所に入れない（none）プラグイン状態の宣言（読み直すと消える。値の型だけを持つ。kit.definePluginStateOf<値の型>()({ id, scope })）
  definePluginStateOf<S>(): DefinePluginStateOf<P, S>

  // キーの既定のキーバインド 1 つ（command はコマンドの本当の id。args はそのコマンドの引数の型。title は自分の文言の短い鍵）
  defineKey<const K extends KeyDef>(def: K & { title?: keyof M & string }): Omit<K, "id"> & { id: Owned<P, K["id"]> }

  // 言語パック: id は言語から付ける（「プラグインの id:言語を小文字にした物」）
  defineLanguagePack<const L extends Omit<LanguagePackDef, "id">>(def: L): L & { id: Owned<P, Lowercase<L["lang"]>> }

  // 開くときに A の値を渡すダイアログ（kit.defineDialogWith<渡す値の型>()({ id, title })。title は自分の文言の短い鍵）
  defineDialogWith<A>(): <const Id extends string, const T extends keyof M & string>(
    def: { id: Id; title: T } & DialogExtras<A>,
  ) => DialogDef<A> & { id: Owned<P, Id> }
}

// 文言だけの組: プラグインの id と、頭を付けた文言の表と、短い鍵から本当の鍵を返す message。定義の関数は持たない（定義を足さない所が文言を引くため）
export interface PluginMessages<P extends string, M extends MessageMap> {
  id: P
  messages: OwnedMessages<P, M>
  message<const K extends keyof M & string>(key: K): Owned<P, K>
}

export function pluginMessages<const P extends string, const M extends MessageMap>(
  plugin: P,
  messages: M,
): PluginMessages<P, M> {
  return {
    id: plugin,
    messages: Object.fromEntries(Object.entries(messages).map(([k, t]) => [`${plugin}:${k}`, t])) as OwnedMessages<
      P,
      M
    >,
    message: <const K extends keyof M & string>(key: K) => `${plugin}:${key}` as Owned<P, K>,
  }
}

export function pluginKit<const P extends string, const M extends MessageMap = Record<never, never>>(
  plugin: P,
  messages: M = {} as M,
): PluginKit<P, M> {
  const { messages: ownMessages, message } = pluginMessages(plugin, messages)
  // テーマキーの宣言（短い名前か、kit.name で頭を付けた id）
  const tokens = (defs: readonly TokenDef[]): TokenDef[] =>
    defs.map(t => (t.id.includes(":") ? t : { ...t, id: owned(plugin, t.id) }))
  // 定義の id・名前・テーマキーの宣言に頭を付ける
  const place = <D extends { id: string }>(def: D): D => {
    const d = def as D & { title?: unknown; tokens?: unknown }
    return {
      ...def,
      id: owned(plugin, def.id),
      ...(typeof d.title === "string" ? { title: message(d.title) } : {}),
      ...(Array.isArray(d.tokens) ? { tokens: tokens(d.tokens) } : {}),
    }
  }
  const kit = {
    id: plugin,
    messages: ownMessages,
    name: (name: string) => owned(plugin, name),
    message,
    plugin: (parts: { tokens?: readonly TokenDef[]; title?: string; description?: string }) => ({
      ...parts,
      ...(parts.tokens ? { tokens: tokens(parts.tokens) } : {}),
      ...(parts.title ? { title: message(parts.title) } : {}),
      ...(parts.description ? { description: message(parts.description) } : {}),
      id: plugin,
      messages: { id: owned(plugin, "messages"), messages: ownMessages },
    }),
    defineShape: place,
    defineConnector: place,
    defineAction: place,
    defineSetting: place,
    definePresentation: place,
    defineTool: place,
    defineToolSet: place,
    definePermission: place,
    defineAnnotation: place,
    defineSystemFolder: place,
    defineBackyard: place,
    defineMail: place,
    defineSubject: place,
    defineScreen: place,
    defineScreenArrangement: place,
    defineEnum: place,
    defineEnumValue: place,
    definePageType: place,
    defineControlCenter: place,
    defineTheme: (def: { id: string; tokens?: Record<string, unknown> }) => {
      const placed = place(def)
      if (!def.tokens) return placed
      const own = Object.entries(def.tokens).map(([k, v]) => [k.includes(":") ? k : owned(plugin, k), v])
      return { ...placed, tokens: Object.fromEntries(own) }
    },
    definePaper: place,
    defineTextColor: place,
    defineSkin: place,
    defineCommand: (def: { id: string }, onScreen?: object) =>
      onScreen === undefined
        ? defineCommand(place(def) as never)
        : defineCommand(place(def) as never, onScreen as never),
    defineScreenCommand: (def: { id: string }) => ({ ...place(def), from: "screen" as const }),
    defineDialog: place,
    defineDialogWith: () => place,
    defineKeyScope: place,
    definePluginState: place,
    defineLibraryAppearance: place,
    definePluginStateOf: () => (def: { id: string }) => ({ ...place(def), address: "none" as const }),
    defineKey: place,
    defineLanguagePack: (def: { lang: string }) => ({ ...def, id: owned(plugin, def.lang.toLowerCase()) }),
  }
  return kit as unknown as PluginKit<P, M>
}
