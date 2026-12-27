// コントロールセンターが、ブックが対象でないアクションを許すか（使えるかの問い inspect.ts と、台帳アセンブルの warning W048 で同じ決まりを使う）
import type { ActionId, SubjectId } from "./catalog"
import { type ActionDef, BASE_TARGETS } from "./def/action"
import type { ControlCenterDef } from "./def/control-center"

// コントロールセンターが、対象の種類（対象の定義）のアクションを全部許すか
const allowsSubject = (center: ControlCenterDef, target: string): boolean =>
  center.subjects === "all" ? !BASE_TARGETS.includes(target) : (center.subjects?.includes(target as SubjectId) ?? false)

// 書庫が対象の物は library、種類が対象の物は subjects、どれでも actions に並べた id で許す。アクションの writes の種類も、全部許されている必要がある
// （どの許し方のアクションも、変える別の種類は許されていなければ使えない）。フォローステップが応じて書く種類は数えない（応じる側の持ち主が、誰が変えても同じに応じる物）
export const centerAllows = (center: ControlCenterDef, def: ActionDef): boolean =>
  (center.actions.includes(def.id as ActionId) ||
    (center.library === "all" && def.target === "library") ||
    allowsSubject(center, def.target)) &&
  (def.writes ?? []).every(s => allowsSubject(center, s))
