// 配置: 利用者が並べ替え・隠せるスロットとメニュー（定義が arrangeable と名乗る物）と、利用者の UI マッピングの差分（設定の role ui-mapping-changes）を、
// 既定の UI マッピング（追加プラグインの物を足した後）に重ねる所。差分はどんな値でも投げない（食い違う値で窓が止まると、設定を開いて戻せない）
import type { ContextMenuId, MenuId, MessageKey, SlotId } from "../core/catalog"
import type { Plugin } from "../store/plugin"
import type { LayoutDef, MenuItem } from "./layout"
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

// 今の並び current を、利用者の並び order で並べ替えた並び: order にあって current にある物を order の順に、order に無い物は、current の中で
// すぐ前にある物の後ろ（前が無ければ先頭）に入れる（足したプラグインの物は、置いてほしいと書いた所に入る）。order にだけある物は使わない
export function arrangedOrder(order: readonly string[], current: readonly string[]): readonly string[] {
  const present = new Set(current)
  const out = order.filter((id, i) => present.has(id) && order.indexOf(id) === i)
  current.forEach((id, i) => {
    if (out.includes(id)) return
    let before = i - 1
    while (before >= 0 && !out.includes(current[before] as string)) before--
    out.splice(before < 0 ? 0 : out.indexOf(current[before] as string) + 1, 0, id)
  })
  return out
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
): LayoutDef {
  if (Object.keys(changes).length === 0) return layout
  const kept = (change: MappingChange) => (id: string) => shown(id) || !(change.hidden ?? []).includes(id)
  const slots = { ...layout.slots } as Record<string, readonly string[]>
  const menus = { ...layout.menus } as Record<string, readonly MenuItem[]>
  const contextMenus = { ...layout.contextMenus } as Record<string, readonly string[]>
  for (const [id, change] of Object.entries(changes)) {
    const kind = arrangeable.get(id)?.kind
    if (kind === "slot" && slots[id]) slots[id] = arrangedOrder(change.order ?? [], slots[id]).filter(kept(change))
    if (kind === "menu" && menus[id]) {
      const items = menus[id]
      const byKey = new Map(items.map(item => [menuItemKey(item), item]))
      const keep = kept(change)
      menus[id] = arrangedOrder(change.order ?? [], [...byKey.keys()]).flatMap(key => {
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
