// ウィジェット（スロットに置けるコンポーネント）・UI マッピング（スロットごとに置くウィジェットの順と、メニューの中身）の定義と、UI マッピングの確かめ
import type { ReactNode } from "react"
import type {
  CommandId,
  ContextMenuId,
  ContextMenuTable,
  LayoutExtras,
  MenuId,
  MessageKey,
  SlotId,
  SlotProps,
  WidgetExtras,
  WidgetId,
  WidgetTable,
} from "../core/catalog"
import { matomezuError, type Problem, problem } from "../core/errors"
import { splitId } from "../core/names"
import { type Warning, warning } from "../core/warnings"
import type { CommandArgs } from "../store/commands"
import type { Plugin } from "../store/plugin"
import type { UiCatalog } from "./plugin"

// 置けるスロットと、描くコンポーネント。置けるスロットは、どれも同じ値（props）を渡すものだけにする。
// スロットとメニューを開けるのはウィジェットとプレゼンテーションのビューだけで、コンポーネントの中で描くスロット（<Slot>）とメニュー（useMenu）、
// 開く右クリックのメニュー（useContextMenu）は opens・menus・contextMenus に全部書く
// （書いたものが、そのスロットとメニューを開ける約束）。ほかのプラグインのスロットを開けてもよい（ステージの骨組みを別のウィジェットにするときなど）
export interface WidgetDef<S extends SlotId = SlotId> extends WidgetExtras {
  id: string // 本当の id（「プラグインの id:名前」。kit.name で作る）
  slots: readonly S[]
  // 名前（パーツポジションの画面の行に出す）。並べ替え・隠せるスロット（ui/arrangement.ts の SlotDef）に置けるウィジェットは書く（無いときは「プラグイン」の「core/catalog.ts」の決まり）
  title?: MessageKey
  // いつも出す物: パーツポジションで隠させない（ビルトインプラグインだけが書ける。追加プラグインが書けば E330）
  alwaysShown?: true
  // ビジターの窓にだけ描く物（利用者の窓では何も描かない）: パーツポジションの画面に出さず、title も要らない（ビルトインプラグインだけが書ける。追加プラグインが書けば E332）
  visitorsOnly?: true
  // 追加プラグインが置いてほしいスロット（slots のうち 1 つ）。動いている matomezu の画面が、既定の UI マッピングに足す（placeAdded）。
  // 置けるスロットが、自分のプラグインが定義したスクリーン（かスクリーンアレンジメント）1 つだけなら、書かなくてもそこに置く
  place?: NoInfer<S> | WidgetPlace<NoInfer<S>>
  opens?: readonly SlotId[]
  // ウィジェットが扱う種類（対象の定義・郵便・アノテーションなど、定義が足す種類）の id。種類の持ち主のプラグインのウィジェットだけが名指せる（違えば台帳アセンブルで E312 の error）。種類ごとに何かを名乗る物（レコードの開き方・郵便箱の画面の選んだ郵便のボタンなど）を、種類の持ち主だけが名乗れるようにする
  forKind?: string
  // スクリーンアレンジメントのウィジェット: スクリーンの定義の id と同じ名前のスロットを、置いたスクリーン 1 枚ごとに開ける（定義 1 つにつきスロット 1 つ。そこに置いたウィジェットが、そのスクリーンを描く。ui/ScreenView.tsx）
  screens?: true
  // 窓の根のウィジェット: スクリーンアレンジメントの定義の id と同じ名前のスロットを開ける（そこに置いたウィジェットが、開いているスクリーンを並べる）
  screenArrangements?: true
  menus?: readonly MenuId[]
  contextMenus?: readonly ContextMenuId[]
  view: (props: SlotProps<S>) => ReactNode
}
// 置いてほしいスロットと、並びの中の位置: before か after のどちらか 1 つに書いたウィジェットのすぐ前・すぐ後ろ（書かなければ末尾）。
// 書いたウィジェットが並びに無ければ置かない（warning W016）。型を通らずに両方書いてあっても置かない（W017）
export type WidgetPlace<S extends SlotId = SlotId> = { slot: S } & (
  | { before?: string; after?: never }
  | { after?: string; before?: never }
)
// どれかのウィジェット（表に入れるときの形）
export interface AnyWidgetDef extends WidgetExtras {
  id: string
  slots: readonly SlotId[]
  title?: MessageKey
  alwaysShown?: true
  visitorsOnly?: true
  place?: SlotId | WidgetPlace
  opens?: readonly SlotId[]
  forKind?: string
  screens?: true
  screenArrangements?: true
  menus?: readonly MenuId[]
  contextMenus?: readonly ContextMenuId[]
  view: (props: never) => ReactNode
}

export const defineWidget = <const Id extends string, const S extends SlotId>(
  def: WidgetDef<S> & { id: Id },
): WidgetDef<S> & { id: Id } => def

// そのスロットに置けるウィジェットの id（ウィジェットの slots にそのスロットがあるもの）
export type WidgetsFor<S extends SlotId> = {
  [W in WidgetId]: WidgetTable[W] extends { slots: readonly (infer T)[] } ? (S extends T ? W : never) : never
}[WidgetId]

// メニューに置けるコマンド（引数を取らないもの）
export type MenuCommandId = { [K in CommandId]: CommandArgs<K> extends [] ? K : never }[CommandId]
// メニューの 1 項目: コマンド 1 つか、並べたうち出ている最初の 1 つを出す切り替え。押されている見た目はコマンドの active が決める
export type MenuItem = MenuCommandId | { either: readonly MenuCommandId[] }
// 右クリックのメニューに置けるコマンド: 引数を取らないものと、そのメニューが受け取る物を引数に取れるもの
export type ContextMenuCommandId<M extends ContextMenuId> = {
  [K in CommandId]: CommandArgs<K> extends []
    ? K
    : CommandArgs<K> extends [infer A]
      ? ContextMenuTable[M] extends A
        ? K
        : never
      : never
}[CommandId]

// 押した物にアンカーがあるときに、どの右クリックのメニューにも足せるコマンド: 引数を取らないものと、押した物のアンカーの id（文字列）を引数に取れるもの
export type AnchorMenuCommandId = {
  [K in CommandId]: CommandArgs<K> extends []
    ? K
    : CommandArgs<K> extends [infer A]
      ? string extends A
        ? K
        : never
      : never
}[CommandId]

// kind が button のメニューを除く、どの右クリックのメニューにも先頭に置けるコマンド: 引数を取らないもの
export type LeadMenuCommandId = { [K in CommandId]: CommandArgs<K> extends [] ? K : never }[CommandId]
// ページのメニューの共通の行に置けるコマンド: 引数を取らないものと、何も入っていない物を引数に取れるもの（ページのメニューが受け取る物は、ページのタイプごとに違うので見ない）と区切り線
type PageMenuEntry =
  | {
      [K in CommandId]: CommandArgs<K> extends []
        ? K
        : CommandArgs<K> extends [infer A]
          ? Record<string, never> extends A
            ? K
            : never
          : never
    }[CommandId]
  | typeof SEPARATOR

// 右プレスメニューに右プレスボタンとして並べられるコマンド: 引数を取らないもの
export type PickerMenuCommandId = LeadMenuCommandId

// 右クリックのメニューの区切り線（種類の違う項目の間に引く）
export const SEPARATOR = "-"
export type ContextMenuEntry<M extends ContextMenuId> = ContextMenuCommandId<M> | typeof SEPARATOR

// 出ている項目の並びから、先頭・末尾・続けての区切り線を消す
export function tidySeparators<T extends string>(entries: readonly (T | typeof SEPARATOR)[]): (T | typeof SEPARATOR)[] {
  const out: (T | typeof SEPARATOR)[] = []
  for (const e of entries) if (e !== SEPARATOR || (out.length > 0 && out.at(-1) !== SEPARATOR)) out.push(e)
  if (out.at(-1) === SEPARATOR) out.pop()
  return out
}

export interface LayoutDef extends LayoutExtras {
  id: string
  slots: { [S in SlotId]?: readonly WidgetsFor<S>[] }
  menus: { [M in MenuId]?: readonly MenuItem[] }
  contextMenus?: { [M in ContextMenuId]?: readonly ContextMenuEntry<M>[] } // 区切り線は SEPARATOR
  // 右クリックで押した物にアンカーが付いていれば、どの右クリックのメニューにも、区切り線のあとの末尾に足すコマンド（押した物のアンカーの id を渡す）
  anchorMenu?: readonly AnchorMenuCommandId[]
  // kind が button のメニューを除く、どの右クリックのメニューにも、先頭に区切り線を挟んで置くコマンド
  leadMenu?: readonly LeadMenuCommandId[]
  // 右プレスメニューに、ポインタを挟んで道具の並びの反対側に並べる右プレスボタンのコマンド。道具を並べない所でも、このどれかが出ていれば右プレスメニューを開く（store/picker.ts）
  pickerMenu?: readonly PickerMenuCommandId[]
  // ページのメニュー（ContextMenuDef の kind が page）の共通の行: head をそのメニューの行の前に、tail を後ろに、区切り線を挟んで並べる（withPageMenus）
  pageMenu?: { head: readonly PageMenuEntry[]; tail: readonly PageMenuEntry[] }
}
export const defineLayout = <const L extends LayoutDef>(def: L): L => def

// プラグイン p が定義したスクリーンとスクリーンアレンジメントの id（どれも、それだけで同じ名前のスロットになる）
function ownScreenSlots(p: Plugin): ReadonlySet<string> {
  return new Set([...(p.screens ?? []), ...(p.screenArrangements ?? [])].map(d => d.id))
}

// place を書かないウィジェットのうち、置けるスロットが、自分のプラグインが定義したスクリーン（かスクリーンアレンジメント）1 つだけの物は、そこに置く。
// ほかのプラグインのスクリーンを描くウィジェット（ステージの骨組みを別のウィジェットにするときなど）は、書かなければ置かない
function screenPlace(w: AnyWidgetDef, own: ReadonlySet<string>): SlotId | undefined {
  const [slot] = w.slots
  return w.slots.length === 1 && slot !== undefined && own.has(slot) ? slot : undefined
}

// UI マッピングに、プラグインが置いてほしいと書いたウィジェット（place）とコマンド（place）を足す。並べた順のプラグインごとに、スロットとメニュー（anchorMenu も）の末尾
// （ウィジェットは before・after に書いた所。WidgetPlace）に足し、右クリックのメニューでは前の項目と区切り線で分ける。UI マッピングにもうあるものは足さない。
// place を書かないウィジェットも、置けるスロットが自分のプラグインのスクリーン（かスクリーンアレンジメント）1 つだけなら、そこに置く（screenPlace）
// （動いている matomezu の画面が、取り込んだプラグインを置くのに使う）
export function placeAdded(layout: LayoutDef, plugins: readonly Plugin[]): LayoutDef {
  return placeAddedWithWarnings(layout, plugins).layout
}

// placeAdded と同じく足し、置かなかったウィジェットごとに warning を返す（before・after に書いたウィジェットが並びに無い W016、両方書いた W017）
export function placeAddedWithWarnings(
  layout: LayoutDef,
  plugins: readonly Plugin[],
): { layout: LayoutDef; warnings: Warning[] } {
  const warnings: Warning[] = []
  const slots = { ...layout.slots } as Record<string, readonly string[]>
  const menus = { ...layout.menus } as Record<string, readonly MenuItem[]>
  const contextMenus = { ...layout.contextMenus } as Record<string, readonly string[]>
  let anchorMenu = (layout.anchorMenu ?? []) as readonly string[]
  let leadMenu = (layout.leadMenu ?? []) as readonly string[]
  let pickerMenu = (layout.pickerMenu ?? []) as readonly string[]
  for (const p of plugins) {
    const own = ownScreenSlots(p)
    const widgets = ((p as { ui?: { widgets?: readonly AnyWidgetDef[] } }).ui?.widgets ?? []).flatMap(w => {
      const place = w.place ?? screenPlace(w, own)
      return place === undefined ? [] : [{ ...w, place }]
    })
    for (const w of widgets) {
      const place: WidgetPlace = typeof w.place === "string" ? { slot: w.place } : (w.place as WidgetPlace)
      const ids = slots[place.slot] ?? []
      if (ids.includes(w.id)) continue
      const { before, after } = place as { before?: string; after?: string } // 型を通らずに届いた追加プラグインは、両方書いていることがある
      if (before !== undefined && after !== undefined) {
        warnings.push(warning("W017", p.id, { widget: w.id, slot: place.slot }))
        continue
      }
      const at = indexFor(ids, place)
      if (at === null) {
        const target = place.before ?? place.after ?? ""
        warnings.push(warning("W016", p.id, { widget: w.id, slot: place.slot, target }))
        continue
      }
      slots[place.slot] = [...ids.slice(0, at), w.id, ...ids.slice(at)]
    }
    const added = new Set<string>()
    for (const c of p.commands ?? []) {
      for (const menu of c.place?.menus ?? [])
        if (!menus[menu]?.flatMap(menuCommands).includes(c.id as never))
          menus[menu] = [...(menus[menu] ?? []), c.id as MenuCommandId]
      for (const menu of c.place?.contextMenus ?? []) {
        if (contextMenus[menu]?.includes(c.id)) continue
        const before = added.has(menu) || !contextMenus[menu]?.length ? [] : [SEPARATOR]
        added.add(menu)
        contextMenus[menu] = [...(contextMenus[menu] ?? []), ...before, c.id]
      }
      if (c.place?.anchorMenu && !anchorMenu.includes(c.id)) anchorMenu = [...anchorMenu, c.id]
      if (c.place?.leadMenu && !leadMenu.includes(c.id)) leadMenu = [...leadMenu, c.id]
      if (c.place?.pickerMenu && !pickerMenu.includes(c.id)) pickerMenu = [...pickerMenu, c.id]
    }
  }
  return { layout: { ...layout, slots, menus, contextMenus, anchorMenu, leadMenu, pickerMenu } as LayoutDef, warnings }
}

// 並びの中の入れる位置: before のすぐ前・after のすぐ後ろ・どちらも書かなければ末尾。書いたウィジェットが並びに無ければ null
function indexFor(ids: readonly string[], place: WidgetPlace): number | null {
  if (place.before !== undefined) return ids.includes(place.before) ? ids.indexOf(place.before) : null
  if (place.after !== undefined) return ids.includes(place.after) ? ids.indexOf(place.after) + 1 : null
  return ids.length
}

// ページのメニュー pageMenus のそれぞれを、UI マッピングの pageMenu の head、区切り線、そのメニューの行（無ければ区切り線も置かない）、区切り線、tail の並びにする。
// 利用者の UI マッピングの差分（パーツポジション）を重ねる前に通し、共通の行もメニューごとの普通の行として隠せるようにする
export function withPageMenus(layout: LayoutDef, pageMenus: ReadonlySet<string>): LayoutDef {
  const { pageMenu } = layout
  if (pageMenu === undefined || pageMenus.size === 0) return layout
  const contextMenus = { ...layout.contextMenus } as Record<string, readonly string[]>
  for (const menu of pageMenus) {
    const own = contextMenus[menu] ?? []
    const middle = own.length > 0 ? [SEPARATOR, ...own] : []
    contextMenus[menu] = tidySeparators([...pageMenu.head, ...middle, SEPARATOR, ...pageMenu.tail])
  }
  return { ...layout, contextMenus } as LayoutDef
}

// UI マッピングから、持ち主のプラグイン（id の頭）が組み込まれていない物を除く（ウィジェット・コマンド・スロット・メニュー・右クリックのメニュー・anchorMenu・leadMenu・pageMenu・pickerMenu）。
// 除いた物ごとに warning W010（plugin は無いプラグイン）。頭の無い名前（土台の言葉）と、持ち主がいる物は残す（無ければ checkLayout が error にする）
export function skipAbsent(
  layout: LayoutDef,
  present: ReadonlySet<string>,
): { layout: LayoutDef; warnings: Warning[] } {
  const warnings: Warning[] = []
  const keep = (kind: string, id: string): boolean => {
    const { owner } = splitId(id)
    if (owner === null || present.has(owner)) return true
    warnings.push(warning("W010", owner, { layout: layout.id, kind, id }))
    return false
  }
  const entries = <V>(table: object, kind: string) =>
    (Object.entries(table) as [string, V][]).filter(([id]) => keep(kind, id))
  const slots = entries<readonly string[]>(layout.slots, "slot").map(
    ([slot, ids]) => [slot, ids.filter(id => keep("widget", id))] as const,
  )
  const menus = entries<readonly MenuItem[]>(layout.menus, "menu").map(
    ([menu, items]) =>
      [
        menu,
        items.flatMap((item): MenuItem[] => {
          if (typeof item === "string") return keep("command", item) ? [item] : []
          const either = item.either.filter(id => keep("command", id))
          return either.length > 0 ? [{ either }] : []
        }),
      ] as const,
  )
  const contextMenus = entries<readonly string[]>(layout.contextMenus ?? {}, "contextMenu").map(
    ([menu, ids]) => [menu, tidySeparators(ids.filter(id => id === SEPARATOR || keep("command", id)))] as const,
  )
  const anchorMenu = (layout.anchorMenu ?? []).filter(id => keep("command", id))
  const leadMenu = (layout.leadMenu ?? []).filter(id => keep("command", id))
  const pickerMenu = (layout.pickerMenu ?? []).filter(id => keep("command", id))
  const pageRows = (ids: readonly string[]) => tidySeparators(ids.filter(id => id === SEPARATOR || keep("command", id)))
  const pageMenu = layout.pageMenu && { head: pageRows(layout.pageMenu.head), tail: pageRows(layout.pageMenu.tail) }
  const skipped = {
    ...layout,
    slots: Object.fromEntries(slots),
    menus: Object.fromEntries(menus),
    contextMenus: Object.fromEntries(contextMenus),
    anchorMenu,
    leadMenu,
    pickerMenu,
    ...(pageMenu && { pageMenu }),
  } as LayoutDef
  return { layout: warnings.length > 0 ? skipped : layout, warnings }
}

// 画面に出す UI マッピング: 持ち主のプラグインが組み込まれていない物を除き（warning W010）、残りを確かめる。食い違いがあれば投げる（E210）
export function shownLayout(
  layout: LayoutDef,
  plugins: readonly Plugin[],
  ui: UiCatalog,
): { layout: LayoutDef; warnings: Warning[] } {
  const skipped = skipAbsent(layout, new Set(plugins.map(p => p.id)))
  const commands = new Set(plugins.flatMap(p => (p.commands ?? []).map(c => c.id)))
  const named = {
    screens: new Set(plugins.flatMap(p => (p.screens ?? []).map(s => s.id))),
    screenArrangements: new Set(plugins.flatMap(p => (p.screenArrangements ?? []).map(s => s.id))),
  }
  const problems = checkLayout(skipped.layout, ui, commands, named)
  if (problems.length > 0) throw matomezuError(problem("E210", { layout: layout.id, count: problems.length }), problems)
  return skipped
}

// UI マッピングのうち、置いたウィジェットとビューが開くスロットとメニューだけを残した物（根を置き換えた UI マッピングや、利用者が隠した物を重ねた UI マッピングから、届かなくなった物を落とす）
export function onlyOpened(layout: LayoutDef, plugins: readonly Plugin[], ui: UiCatalog): LayoutDef {
  const named = {
    screens: new Set(plugins.flatMap(p => (p.screens ?? []).map(s => s.id))),
    screenArrangements: new Set(plugins.flatMap(p => (p.screenArrangements ?? []).map(s => s.id))),
  }
  const open = opened(layout, ui.widgets, named, [...ui.dialogSlots.values()].flat())
  // 右クリックのメニューは、ビュー（プレゼンテーション・線・アイテム・ダイアログ）が開く物も数える（checkLayout と同じ）
  for (const view of [...ui.presentationViews.values(), ...ui.connectors.values(), ...ui.items.values()])
    for (const m of view.contextMenus ?? []) open.contextMenus.add(m)
  for (const menus of ui.dialogContextMenus.values()) for (const m of menus) open.contextMenus.add(m)
  const keep = <T>(of: Record<string, T> | undefined, by: ReadonlySet<string>) =>
    Object.fromEntries(Object.entries(of ?? {}).filter(([k]) => by.has(k)))
  return {
    ...layout,
    slots: keep(layout.slots as Record<string, readonly string[]>, open.slots),
    menus: keep(layout.menus as Record<string, readonly MenuItem[]>, open.menus),
    contextMenus: keep(layout.contextMenus as Record<string, readonly unknown[]> | undefined, open.contextMenus),
  }
}

export const menuCommands = (item: MenuItem): readonly MenuCommandId[] =>
  typeof item === "string" ? [item] : item.either

// 根のスロット（土台が開ける）
export const ROOT_SLOT = "root" satisfies SlotId
// 止めた所の印のスロット（土台が開ける。ui/plugin-view-boundary.tsx）
export const STOPPED_SLOT = "stopped" satisfies SlotId

// UI マッピングの食い違い: 知らないウィジェット・置けないスロットに置いたウィジェット・インスタンスに無いコマンド・
// 中身を書いたのに、置いたウィジェットとダイアログのビューのどれも開けないスロットとメニュー、置いたウィジェットとプレゼンテーション・アイテム・ダイアログのビューのどれも開かない右クリックのメニュー（無ければ空）
export function checkLayout(
  layout: LayoutDef,
  views: {
    widgets: ReadonlyMap<string, AnyWidgetDef>
    presentationViews: ReadonlyMap<string, { contextMenus?: readonly string[] }>
    connectors: ReadonlyMap<string, { contextMenus?: readonly string[] }>
    items: ReadonlyMap<string, { contextMenus?: readonly string[] }>
    dialogContextMenus: ReadonlyMap<string, readonly string[]>
    dialogSlots: ReadonlyMap<string, readonly string[]>
  },
  commands: ReadonlySet<string>,
  // 定義の id と同じ名前のスロットを持つ定義: スクリーンの定義と、スクリーンアレンジメントの定義の id
  named: { screens: ReadonlySet<string>; screenArrangements: ReadonlySet<string> },
): Problem[] {
  const { widgets } = views
  const problems: Problem[] = []
  for (const [slot, ids] of Object.entries(layout.slots) as [string, readonly string[]][])
    for (const id of ids) {
      const w = widgets.get(id)
      if (!w) problems.push(problem("E207", { layout: layout.id, slot, widget: id }))
      else if (!(w.slots as readonly string[]).includes(slot))
        problems.push(problem("E208", { layout: layout.id, slot, widget: id }))
    }
  for (const [menu, items] of Object.entries(layout.menus) as [string, readonly MenuItem[]][])
    for (const id of items.flatMap(menuCommands))
      if (!commands.has(id)) problems.push(problem("E209", { layout: layout.id, menu, command: id }))
  const contextMenus = Object.entries(layout.contextMenus ?? {}) as [string, readonly string[]][]
  for (const [menu, ids] of contextMenus)
    for (const id of ids)
      if (id !== SEPARATOR && !commands.has(id))
        problems.push(problem("E209", { layout: layout.id, menu, command: id }))
  for (const id of layout.anchorMenu ?? [])
    if (!commands.has(id)) problems.push(problem("E209", { layout: layout.id, menu: "anchorMenu", command: id }))
  for (const id of layout.leadMenu ?? [])
    if (!commands.has(id)) problems.push(problem("E209", { layout: layout.id, menu: "leadMenu", command: id }))
  for (const id of layout.pickerMenu ?? [])
    if (!commands.has(id)) problems.push(problem("E209", { layout: layout.id, menu: "pickerMenu", command: id }))
  for (const id of [...(layout.pageMenu?.head ?? []), ...(layout.pageMenu?.tail ?? [])])
    if (id !== SEPARATOR && !commands.has(id))
      problems.push(problem("E209", { layout: layout.id, menu: "pageMenu", command: id }))
  const {
    slots,
    menus,
    contextMenus: openedMenus,
  } = opened(layout, widgets, named, [...views.dialogSlots.values()].flat())
  for (const view of [...views.presentationViews.values(), ...views.connectors.values(), ...views.items.values()])
    for (const m of view.contextMenus ?? []) openedMenus.add(m)
  for (const menus of views.dialogContextMenus.values()) for (const m of menus) openedMenus.add(m)
  for (const [slot, ids] of Object.entries(layout.slots) as [string, readonly string[]][])
    if (ids.length > 0 && !slots.has(slot)) problems.push(problem("E211", { layout: layout.id, slot }))
  for (const [menu, items] of Object.entries(layout.menus) as [string, readonly MenuItem[]][])
    if (items.length > 0 && !menus.has(menu)) problems.push(problem("E212", { layout: layout.id, menu }))
  for (const [menu, ids] of contextMenus)
    if (ids.length > 0 && !openedMenus.has(menu)) problems.push(problem("E213", { layout: layout.id, menu }))
  return problems
}

// 画面に開くスロットとメニュー（右クリックのメニューも）: 土台が開けるスロットと、ダイアログのビューが描くスロットから、置いたウィジェットが開けるものをたどる。
// screens・screenArrangements を名乗るウィジェットは、その種類の定義 named の id と同じ名前のスロットを全部開ける
function opened(
  layout: LayoutDef,
  widgets: ReadonlyMap<string, AnyWidgetDef>,
  named: { screens: ReadonlySet<string>; screenArrangements: ReadonlySet<string> },
  // ダイアログのビューが描くスロット（ダイアログはどこからでも開けるので、根のスロットと同じく開いている）
  dialogSlots: readonly string[],
) {
  const slots = new Set<string>([ROOT_SLOT, STOPPED_SLOT, ...dialogSlots])
  const menus = new Set<string>()
  const contextMenus = new Set<string>()
  const next = [...slots]
  for (let slot = next.pop(); slot !== undefined; slot = next.pop())
    for (const id of (layout.slots as Record<string, readonly string[] | undefined>)[slot] ?? []) {
      const w = widgets.get(id)
      const byDefs = [...(w?.screens ? named.screens : []), ...(w?.screenArrangements ? named.screenArrangements : [])]
      for (const s of [...(w?.opens ?? []), ...byDefs]) if (!slots.has(s)) next.push(slots.add(s) && s)
      for (const m of w?.menus ?? []) menus.add(m)
      for (const m of w?.contextMenus ?? []) contextMenus.add(m)
    }
  return { slots, menus, contextMenus }
}
