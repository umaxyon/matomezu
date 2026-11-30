// コントロールセンターの subjects（対象の種類で許すアクション）を当てる所: アクションが変える種類と、それに応じるフォローステップが書く種類が許されているか
import type { SubjectId } from "../catalog"
import type { CoreCatalog } from "../core-catalog"
import { type ActionDef, BASE_TARGETS } from "../def/action"
import type { ControlCenterDef } from "../def/control-center"
import { followedWrites } from "./follow"

// コントロールセンターが、対象の種類（対象の定義）のアクションを全部許すか
export const centerAllowsSubject = (center: ControlCenterDef, target: string): boolean =>
  center.subjects === "all" ? !BASE_TARGETS.includes(target) : (center.subjects?.includes(target as SubjectId) ?? false)

// アクションの writes の種類と、アクションが変える種類に応じるフォローステップが書く種類（その先に応じる物も）が全部許されているか
// （コントロールセンターの actions に並べたアクションも、変える別の種類は許されていなければ使えない）
export function centerAllowsWrites(catalog: CoreCatalog, center: ControlCenterDef, def: ActionDef): boolean {
  const writes = [...(def.writes ?? []), ...followedWrites(catalog, [def.target, ...(def.writes ?? [])])]
  return writes.every(s => centerAllowsSubject(center, s))
}
