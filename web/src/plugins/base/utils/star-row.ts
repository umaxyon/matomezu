// 星の列: 同じ大きさの星を、大きさに比べた決まった間で横に並べた物（図面の星の段階評価・チャートの表の星など）。見た目は StarRow
// 星の数の範囲と既定
export const STAR_COUNT = { min: 1, max: 10, default: 5 } as const
// 塗る刻み: 星ごと（whole）か、星の半分まで（half）
export const STAR_STEPS = ["whole", "half"] as const
export type StarStep = (typeof STAR_STEPS)[number]

// 星どうしの間（星の大きさに対する割合）
const GAP_RATE = 0.2

// 星の間（px）
export const starGap = (starSize: number): number => Math.round(starSize * GAP_RATE)
// 星の数 max の、大きさ starSize の星の列の幅
export const starRowWidth = (max: number, starSize: number): number => max * starSize + (max - 1) * starGap(starSize)
