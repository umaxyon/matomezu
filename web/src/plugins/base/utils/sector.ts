// 円グラフの扇の形（SVG の path）
// 中心 (cx, cy)・半径 r の、角度 a0〜a1（12 時から右回りのラジアン）の扇。一周なら円
export function sectorPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  if (a1 - a0 >= 2 * Math.PI - 1e-9)
    return `M${cx},${cy - r}A${r},${r} 0 1 1 ${cx},${cy + r}A${r},${r} 0 1 1 ${cx},${cy - r}Z`
  const p = (a: number) => `${cx + r * Math.sin(a)},${cy - r * Math.cos(a)}`
  return `M${cx},${cy}L${p(a0)}A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}Z`
}
