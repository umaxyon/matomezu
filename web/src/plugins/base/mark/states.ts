// マークのプラグイン状態の宣言: この窓で付けたばかりのマークの id（マークのレイヤーが最初に描くときだけ、鳥が飛んでくるか顔を出す。描いたら外す）
import { kit } from "../kit"

// 付けたばかりのマークが無いときの値
const NONE_ARRIVING: readonly string[] = []

export const MARK_ARRIVING = kit.definePluginStateOf<readonly string[]>()({
  id: "mark-arriving",
  scope: "window",
  default: NONE_ARRIVING,
})

export const MARK_STATES = [MARK_ARRIVING] as const
