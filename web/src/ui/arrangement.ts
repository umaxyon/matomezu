// 配置: 利用者が並べ替え・隠せるスロットとメニュー（定義が arrangeable と名乗る物）と、利用者の UI マッピングの差分（設定の role ui-mapping-changes）を、
// 既定の UI マッピング（追加プラグインの物を足した後）に重ねる所。差分はどんな値でも投げない（食い違う値で窓が止まると、設定を開いて戻せない）
import type { ContextMenuId, MenuId, MessageKey, SlotId } from "../core/catalog"
import type { Plugin } from "../store/plugin"
import type { AnyWidgetDef, LayoutDef, MenuItem } from "./layout"
import { menuCommands, SEPARATOR, tidySeparators } from "./layout"
import type { UiCatalog } from "./plugin"

// 並べ替え・隠せるスロットの定義（並べ替えられる物だけ書く。そこに置けるウィジェットは title を名乗る）
export interface SlotDef {
  id: SlotId
  title: MessageKey
  arrangeable: true
}
// 並べ替え・隠せるメニューの定義
export interface MenuDef {
  id: MenuId
  title: MessageKey
  arrangeable: true
}
// 隠せる右クリックのメニューの定義（並べ替えない。区切り線の分け方は UI マッピングのまま）
export interface ContextMenuDef {
  id: ContextMenuId
  title: MessageKey
  arrangeable: true
}

// 台帳に入れた、並べ替え・隠せる物 1 つ: 種類・名前・持ち主のプラグイン
export interface ArrangeableEntry {
  kind: "slot" | "menu" | "contextMenu"
  title: MessageKey
  plugin: string
}

// 利用者の UI マッピングの差分: スロットかメニューの id → 並び（order。今のインスタンスに無い id も残す）と隠す物（hidden）。メニューの either の組は、先頭のコマンドの id で呼ぶ
interface MappingChange {
  order?: readonly string[]
  hidden?: readonly string[]
}
export type MappingChanges = Readonly<Record<string, MappingChange>>

// 設定の値 value から読める差分だけを取る（形に合わない所は無いものとする）
export function mappingChangesOf(value: unknown): MappingChanges {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {}
  const ids = (v: unknown): readonly string[] | undefined =>
    Array.isArray(v) ? v.filter((s): s is string => typeof s === "string") : undefined
  const out: Record<string, MappingChange> = {}
  for (const [id, change] of Object.entries(value)) {
    if (typeof change !== "object" || change === null) continue
    const order = ids((change as { order?: unknown }).order)
    const hidden = ids((change as { hidden?: unknown }).hidden)
    out[id] = { ...(order ? { order } : {}), ...(hidden ? { hidden } : {}) }
  }
  return out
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

// 追加プラグイン added が置いてほしいと書いた所: ウィジェットは place の before・after（スロットだけなら末尾）、メニューに足すコマンドは末尾
export function addedPlaces(added: readonly Plugin[]): ReadonlyMap<string, AddedPlace> {
  const places = new Map<string, AddedPlace>()
  for (const p of added) {
    for (const w of (p as { ui?: { widgets?: readonly AnyWidgetDef[] } }).ui?.widgets ?? []) {
      if (w.place === undefined) continue
      const place = w.place as string | { before?: string; after?: string }
      places.set(
        w.id,
        typeof place === "string"
          ? {}
          : { ...(place.before ? { before: place.before } : {}), ...(place.after ? { after: place.after } : {}) },
      )
    }
    for (const c of p.commands ?? []) if (c.place?.menus?.length) places.set(c.id, {})
  }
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

// UI マッピング layout に差分 changes を重ねる: arrangeable のスロットとメニューは並べ替えて隠し、右クリックのメニューは隠すだけ。
// shown(id) が真の物（alwaysShown のウィジェットとコマンド）は隠さない。arrangeable でないスロット・メニューへの差分は使わない
export function withMappingChanges(
  layout: LayoutDef,
  changes: MappingChanges,
  arrangeable: ReadonlyMap<string, ArrangeableEntry>,
  shown: (id: string) => boolean,
  places: ReadonlyMap<string, AddedPlace> = new Map(),
): LayoutDef {
  if (Object.keys(changes).length === 0) return layout
  const kept = (change: MappingChange) => (id: string) => shown(id) || !(change.hidden ?? []).includes(id)
  const slots = { ...layout.slots } as Record<string, readonly string[]>
  const menus = { ...layout.menus } as Record<string, readonly MenuItem[]>
  const contextMenus = { ...layout.contextMenus } as Record<string, readonly string[]>
  for (const [id, change] of Object.entries(changes)) {
    const kind = arrangeable.get(id)?.kind
    if (kind === "slot" && slots[id])
      slots[id] = arrangedOrder(change.order ?? [], slots[id], places).filter(kept(change))
    if (kind === "menu" && menus[id]) {
      const items = menus[id]
      const byKey = new Map(items.map(item => [menuItemKey(item), item]))
      const keep = kept(change)
      menus[id] = arrangedOrder(change.order ?? [], [...byKey.keys()], places).flatMap(key => {
        const item = byKey.get(key) as MenuItem
        return menuCommands(item).some(shown) || keep(key) ? [item] : []
      })
    }
    if (kind === "contextMenu" && contextMenus[id]) {
      const keep = kept(change)
      contextMenus[id] = tidySeparators(contextMenus[id].filter(e => e === SEPARATOR || keep(e)))
    }
  }
  return { ...layout, slots, menus, contextMenus } as LayoutDef
}
