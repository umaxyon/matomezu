// 配置: 利用者が並べ替え・隠せるスロットとメニュー（定義が arrangeable と名乗る物）と、利用者の UI マッピングの差分（設定の role ui-mapping-changes）を、
// 既定の UI マッピング（追加プラグインの物を足した後）に重ねる所。差分はどんな値でも投げない（食い違う値で窓が止まると、設定を開いて戻せない）
import type { ContextMenuId, MenuId, MessageKey, SlotId } from "../core/catalog"
import { splitId } from "../core/names"
import type { MappingChange, MappingChanges } from "../core/ui-mapping-changes"
import type { Plugin } from "../store/plugin"
import type { AnyWidgetDef, LayoutDef, MenuItem } from "./layout"
import { menuCommands, SEPARATOR, tidySeparators } from "./layout"
import type { UiCatalog } from "./plugin"

// 利用者に許す事: 並べ替えだけ（order）・隠すだけ（hide）・両方（both）
type Arrange = "order" | "hide" | "both"

// 利用者が並べ替え・隠せるスロットの定義（許す物だけ書く。そこに置けるウィジェットは title を名乗る）
export interface SlotDef {
  id: SlotId
  title: MessageKey
  arrange: Arrange
}
// 利用者が並べ替え・隠せるメニューの定義
export interface MenuDef {
  id: MenuId
  title: MessageKey
  arrange: Arrange
}
// 利用者が項目を隠せる右クリックのメニューの定義（並べ替えない。区切り線の分け方は UI マッピングのまま）
export interface ContextMenuDef {
  id: ContextMenuId
  title: MessageKey
}

// 台帳に入れた、並べ替え・隠せる物 1 つ: 種類・名前・持ち主のプラグイン・許す事
export interface ArrangeableEntry {
  kind: "slot" | "menu" | "contextMenu"
  title: MessageKey
  plugin: string
  arrange: Arrange
}

// 追加プラグインが置いてほしいと書いた所: before・after の物の前・後ろか、どちらも無ければ末尾
export interface AddedPlace {
  before?: string
  after?: string
}

// 今の並び current を、利用者の並び order で並べ替えた並び: order にあって current にある物を order の順に入れ、order に無い物は、
// 追加プラグインの物なら置いてほしいと書いた所（places。書いた物が並びに無ければ下と同じ）に、ほかは current の中ですぐ前にある物の後ろ（前が無ければ先頭）に入れる。
// order にだけある物は使わない
export function arrangedOrder(
  order: readonly string[],
  current: readonly string[],
  places: ReadonlyMap<string, AddedPlace> = new Map(),
): readonly string[] {
  const present = new Set(current)
  const out = order.filter((id, i) => present.has(id) && order.indexOf(id) === i)
  const missing = current.filter(id => !out.includes(id))
  const byNeighbour = (id: string) => {
    let before = current.indexOf(id) - 1
    while (before >= 0 && !out.includes(current[before] as string)) before--
    out.splice(before < 0 ? 0 : out.indexOf(current[before] as string) + 1, 0, id)
  }
  // 追加プラグインの物は、ほかの物が入ってから置く（書いた物が後から入ることがある）
  for (const id of missing) if (!places.has(id)) byNeighbour(id)
  for (const id of missing) {
    const place = places.get(id)
    if (!place) continue
    const anchor = place.before ?? place.after
    if (anchor === undefined) out.push(id)
    else if (out.includes(anchor)) out.splice(out.indexOf(anchor) + (place.before !== undefined ? 0 : 1), 0, id)
    else byNeighbour(id)
  }
  return out
}

// 追加プラグイン added が置いてほしいと書いた所: ウィジェット（見た目の台帳 ui から引く）は place の before・after（スロットだけなら末尾）、メニューに足すコマンドは末尾
export function addedPlaces(added: readonly Plugin[], ui: UiCatalog): ReadonlyMap<string, AddedPlace> {
  const ids = new Set(added.map(p => p.id))
  const places = new Map<string, AddedPlace>()
  for (const w of ui.widgets.values()) {
    if (w.place === undefined || !ids.has(splitId(w.id).owner ?? "")) continue
    const place = w.place
    places.set(
      w.id,
      typeof place === "string"
        ? {}
        : { ...(place.before ? { before: place.before } : {}), ...(place.after ? { after: place.after } : {}) },
    )
  }
  for (const p of added) for (const c of p.commands ?? []) if (c.place?.menus?.length) places.set(c.id, {})
  return places
}

// メニューの 1 項目の呼び名（either の組は先頭のコマンド）
const menuItemKey = (item: MenuItem): string => menuCommands(item)[0] ?? ""

// いつも出す物（alwaysShown）のウィジェットとコマンドの id
export function alwaysShownIds(plugins: readonly Plugin[], ui: UiCatalog): ReadonlySet<string> {
  return new Set([
    ...[...ui.widgets.values()].filter(w => w.alwaysShown).map(w => w.id),
    ...plugins.flatMap(p => (p.commands ?? []).filter(c => c.alwaysShown).map(c => c.id)),
  ])
}

// 隠させない物: いつも出す物 shown と、それを開く物（UI マッピング layout で、隠させない物を置いたスロットを opens に書くか、
// 隠させない物を並べたメニューを menus に書くウィジェット widgets。開く物を開く物も同じ）。設定へ行く道のように、行き先にだけ印を付ければ途中も守る
export function withOpeners(
  layout: LayoutDef,
  widgets: ReadonlyMap<string, AnyWidgetDef>,
  shown: ReadonlySet<string>,
): ReadonlySet<string> {
  const out = new Set(shown)
  const slots = layout.slots as Readonly<Record<string, readonly string[]>>
  const menus = layout.menus as Readonly<Record<string, readonly MenuItem[]>>
  for (let grown = true; grown; ) {
    grown = false
    for (const w of widgets.values()) {
      if (out.has(w.id)) continue
      const opens =
        (w.opens ?? []).some(s => (slots[s] ?? []).some(id => out.has(id))) ||
        (w.menus ?? []).some(m => (menus[m] ?? []).flatMap(menuCommands).some(c => out.has(c)))
      if (opens) {
        out.add(w.id)
        grown = true
      }
    }
  }
  return out
}

// UI マッピング layout に差分 changes を重ねる: arrangeable のスロットとメニューは並べ替えて隠し、右クリックのメニューは隠すだけ。
// いつも出す物 shown（alwaysShown のウィジェットとコマンド）とそれを開く物（withOpeners）は隠さない。並べ替え・隠せる物（arrangeable）でない所への差分と、
// 許していない事（arrange）の差分は使わない
export function withMappingChanges(
  layout: LayoutDef,
  changes: MappingChanges,
  arrangeable: ReadonlyMap<string, ArrangeableEntry>,
  widgets: ReadonlyMap<string, AnyWidgetDef>,
  shown: ReadonlySet<string>,
  places: ReadonlyMap<string, AddedPlace> = new Map(),
): LayoutDef {
  if (Object.keys(changes).length === 0) return layout
  const protectedIds = withOpeners(layout, widgets, shown)
  const kept = (change: MappingChange) => (id: string) => protectedIds.has(id) || !(change.hidden ?? []).includes(id)
  const slots = { ...layout.slots } as Record<string, readonly string[]>
  const menus = { ...layout.menus } as Record<string, readonly MenuItem[]>
  const contextMenus = { ...layout.contextMenus } as Record<string, readonly string[]>
  for (const [id, given] of Object.entries(changes)) {
    const entry = arrangeable.get(id)
    if (!entry) continue
    const kind = entry.kind
    // 許していない事の差分は使わない
    const change: MappingChange = {
      ...(entry.arrange !== "hide" && given.order ? { order: given.order } : {}),
      ...(entry.arrange !== "order" && given.hidden ? { hidden: given.hidden } : {}),
    }
    if (kind === "slot" && slots[id])
      slots[id] = arrangedOrder(change.order ?? [], slots[id], places).filter(kept(change))
    if (kind === "menu" && menus[id]) {
      const items = menus[id]
      const byKey = new Map(items.map(item => [menuItemKey(item), item]))
      const keep = kept(change)
      menus[id] = arrangedOrder(change.order ?? [], [...byKey.keys()], places).flatMap(key => {
        const item = byKey.get(key) as MenuItem
        return menuCommands(item).some(c => protectedIds.has(c)) || keep(key) ? [item] : []
      })
    }
    if (kind === "contextMenu" && contextMenus[id]) {
      const keep = kept(change)
      contextMenus[id] = tidySeparators(contextMenus[id].filter(e => e === SEPARATOR || keep(e)))
    }
  }
  return { ...layout, slots, menus, contextMenus } as LayoutDef
}
