// 動きの長さは base の MOTION_MS（CSS の --motion と同じ値）。CSS の transition の終わりを待って状態を切り替える
import { MOTION_MS } from "../base"

// 入る側を、畳んだ状態で 1 回描いてから開くための待ち
export const ENTER_FRAME_MS = 50

// 出る側: タスクボードが右へ出る（--motion）→ 枠が閉じる（--motion）の後に取り除く
export const LEAVE_REMOVE_MS = MOTION_MS * 2 + 80

// 最大化・元に戻すで、レーンやタスクボードが広がり（縮み）終わるまでの長さ。その間、広がるレーンのチケットカードを隠し、見える所から遠いチケットカードを休ませる
export const LANE_SETTLE_MS = MOTION_MS + 20

// 最大化を元に戻すとき、畳んでいたほかのタスクボードが、枠が開いてから右から入り終わるまでの長さ
export const BOARDS_BACK_MS = MOTION_MS * 2 + 20

// 鳥がチケットカードに立ち寄る速さ（鳥の歩く動きの既定の速さに対する倍率）と、チケットカードの上の辺の上に空ける、鳥の場所（鳥の高さ 48px の分より少し広く）
export const VISIT_PACE = 1.5
export const CARD_VISIT_ROOM = 56
