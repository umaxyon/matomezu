// 画面の動き（遷移とアニメーション）が続いているか。終わりのない物と、長い物（鳥の歩きなど）は、画面の動きに数えない

// これより長い物は数えない（ミリ秒）
const LONG = 1000

// 続いている動きのうち、動かす要素が moves に当たる物があるか
export function screenMoving(moves: (el: Element) => boolean): boolean {
  return (document.getAnimations?.() ?? []).some(a => {
    if (a.playState !== "running") return false
    const effect = a.effect
    if (!(effect instanceof KeyframeEffect) || !effect.target) return false
    return Number(effect.getComputedTiming().endTime) <= LONG && moves(effect.target)
  })
}
