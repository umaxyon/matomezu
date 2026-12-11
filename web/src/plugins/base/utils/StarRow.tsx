// 星の列を描く svg（幅と高さは starRowWidth と星の大きさ）。値 value の所まで塗り、端数はその星の左からその割合だけ塗る。
// 塗りの色 fill と空の星の線の色 empty は CSS の色（var(...) も）で受ける。塗った星の線は塗りを少し暗くした色
import { starGap, starRowWidth } from "./star-row"

// 星 1 つの形（20 四方）
const STAR = "10,0.5 12.65,6.86 19.51,7.41 14.28,11.89 15.88,18.59 10,15 4.12,18.59 5.72,11.89 0.49,7.41 7.35,6.86"
const LINE = { strokeWidth: 1.3, strokeLinejoin: "round" } as const

export function StarRow({
  value,
  max,
  starSize,
  fill,
  empty,
  x,
  y,
}: {
  value: number
  max: number
  starSize: number
  fill: string
  empty: string
  x?: number
  y?: number
}) {
  const pitch = starSize + starGap(starSize)
  return (
    <svg x={x} y={y} width={starRowWidth(max, starSize)} height={starSize} overflow="visible" aria-hidden="true">
      {Array.from({ length: max }, (_, n) => n).map(i => {
        const part = Math.max(0, Math.min(1, value - i))
        return (
          <svg key={i} x={i * pitch} y={0} width={starSize} height={starSize} viewBox="0 0 20 20" aria-hidden="true">
            <polygon points={STAR} fill="none" stroke={empty} {...LINE} />
            {part > 0 && (
              <svg width={20 * part} height={20} viewBox={`0 0 ${20 * part} 20`} overflow="hidden" aria-hidden="true">
                <polygon points={STAR} fill={fill} stroke={`color-mix(in srgb, ${fill} 80%, #000)`} {...LINE} />
              </svg>
            )}
          </svg>
        )
      })}
    </svg>
  )
}
