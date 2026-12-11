// 拡大縮小の手の計算（倍率の範囲は持たない。ステージと、倍率を自前で持つビュー〈ストーリーの地図など〉が、自分の範囲に収めて使う）:
// 倍率を変えるホイールか（Ctrl。Mac は Cmd も。トラックパッドのピンチは Ctrl 付きで来る）・回した量からかける倍率・拡大・縮小のボタンで動く先

const BUTTON_STEP = 0.1 // 拡大・縮小のボタンで動く倍率
const WHEEL_RATE = 0.0015 // Ctrl+ホイールで、回した量 1 あたりにかける倍率の指数

// 倍率を変えるホイールか
export const isZoomWheel = (e: { ctrlKey: boolean; metaKey: boolean }): boolean => e.ctrlKey || e.metaKey

// 回した量 delta（下へ回すと正）で、倍率にかける数
export const wheelScale = (delta: number): number => Math.exp(-delta * WHEEL_RATE)

// 倍率 zoom から、dir（1 で大きく、-1 で小さく）の向きの次の BUTTON_STEP の倍数
export function nextZoomStep(zoom: number, dir: 1 | -1): number {
  const steps = Math.round(zoom * 1000) / (BUTTON_STEP * 1000)
  const next = dir > 0 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1
  return Math.round(next * BUTTON_STEP * 100) / 100
}
