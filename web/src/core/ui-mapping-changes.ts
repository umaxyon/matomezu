// 利用者の UI マッピングの差分（設定の role ui-mapping-changes の値）の形と読み方。画面が UI マッピングに重ね（ui/arrangement.ts）、
// 常駐がアンインストールしたプラグインの物を消す（core/settings.ts の settingsWithPluginsOff）
import { z } from "zod"
import { splitId } from "./names"

// スロットかメニューの id → 並び（order。今のインスタンスに無い id も残す）と隠す物（hidden）。メニューの either の組は、先頭のコマンドの id で呼ぶ
export const UiMappingChangesSchema = z.record(
  z.string(),
  z.object({ order: z.array(z.string()).optional(), hidden: z.array(z.string()).optional() }),
)
export type MappingChange = { readonly order?: readonly string[]; readonly hidden?: readonly string[] }
export type MappingChanges = Readonly<Record<string, MappingChange>>

// 設定の値 value から読める差分だけを取る（形に合わない所は無いものとする。食い違う値で窓が止まると、設定を開いて戻せない）
export function readMappingChanges(value: unknown): MappingChanges {
  const parsed = UiMappingChangesSchema.safeParse(value)
  if (parsed.success) return parsed.data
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

// 差分 changes から、プラグイン plugins（id の持ち主で見る）が持つスロット・メニューと、その物の id を消した差分
export function withoutPluginsIn(changes: MappingChanges, plugins: readonly string[]): MappingChanges {
  const theirs = (id: string) => plugins.includes(splitId(id).owner ?? "")
  const out: Record<string, MappingChange> = {}
  for (const [id, change] of Object.entries(changes)) {
    if (theirs(id)) continue
    out[id] = {
      ...(change.order ? { order: change.order.filter(e => !theirs(e)) } : {}),
      ...(change.hidden ? { hidden: change.hidden.filter(e => !theirs(e)) } : {}),
    }
  }
  return out
}
