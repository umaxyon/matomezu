// コントロールセンターの定義: ブックでない、利用者に 1 つの入口。ブックの一覧・利用者の設定・対象の定義の種類（郵便などのレコード）を変えるアクション
// （どれもブックが対象でない）を許すかと、利用者の設定の項目のうち変えさせない物を決める。ページのタイプの actions とは別で、ページのタイプはこれを知らない
import type { ActionId, ControlCenterExtras, SubjectId, UserSettingId } from "../catalog"

export interface ControlCenterDef extends ControlCenterExtras {
  id: string
  // 許すアクションの id（ブックが対象でない物）。library でも subjects でも許さず、ここにも無いアクションは断る
  actions: readonly ActionId[]
  // "all" なら、書庫が対象のアクションを全部許す（追加プラグインの物も）。書かなければ、actions に並べた物だけを許す
  library?: "all"
  // 対象の種類（対象の定義）のうち、そのアクションを全部許す物。"all" は宣言された種類全部（追加プラグインの種類も）。書かなければ、どの種類のアクションも許さない
  subjects?: readonly SubjectId[] | "all"
  // 利用者の設定の項目のうち変えさせない物の id（利用者にも AI にも。組織のコントロールセンターで決める）
  fixedUserSettings?: readonly UserSettingId[]
}
