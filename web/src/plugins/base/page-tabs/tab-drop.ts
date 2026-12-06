// ページタブをドラッグしているときの、落とす所の計算（純粋）

// ポインタの x（タブの中心の x と同じ座標）で、動かすタブを除いたタブの並び（centers は左から順の中心の x）の何番目に入るか。
// 中心より右にあれば、そのタブの後ろ。返す値はアクション page-move の index にそのまま使える
export function dropIndex(centers: readonly number[], x: number): number {
  return centers.filter(c => c < x).length
}

// 見せる並び shown（隠しページを除いた並びの id）で、moved を除いて数えた index 番目の位置を、元の並び whole（id）で moved を除いて数えた位置に直す
// （見せる並びで次に在る物の前。見せる並びの終わりなら、元の並びの終わり）。アクションには元の並びの位置を渡す
export function wholeIndexOf(whole: readonly string[], shown: readonly string[], moved: string, index: number): number {
  const rest = whole.filter(id => id !== moved)
  const before = shown.filter(id => id !== moved)[index]
  return before === undefined ? rest.length : rest.indexOf(before)
}
