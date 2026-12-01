// コントロールセンターの枠を退かせる名乗りと、コンテンツエリアの全部を覆う名乗りの持ち方（窓のプラグイン状態。名乗った物の id の並び。読み直すと消える）。フックは maximize.tsx
import { kit } from "../kit"

// 名乗った物が無いときの値
const NO_CLAIMS: readonly string[] = []

export const MAXIMIZERS = kit.definePluginStateOf<readonly string[]>()({
  id: "control-center-maximizers",
  scope: "window",
  default: NO_CLAIMS,
})

// コンテンツエリアの全部（フッタフレームも）を覆う名乗り（AreaModal の covers が content-area の物が出している間）
export const COVERERS = kit.definePluginStateOf<readonly string[]>()({
  id: "control-center-coverers",
  scope: "window",
  default: NO_CLAIMS,
})
