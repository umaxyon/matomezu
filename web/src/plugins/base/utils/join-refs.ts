// 同じ要素に付ける ref をまとめる

// biome-ignore lint/suspicious/noConfusingVoidType: 何も返さない ref と、片付けの関数を返す ref の両方を受ける
type JoinedRef<E> = (el: E | null) => (() => void) | undefined | void

// 同じ要素に付ける ref をまとめた物。片付けの関数を返す ref（アンカー・画面区画）はそれで、返さない ref は null を渡して外す。
// 手で順に呼ぶと、片付けの関数を捨てて外し忘れる。描くたびに作ると付け直すので、useMemo で取っておく
export function joinRefs<E>(...refs: readonly JoinedRef<E>[]): (el: E) => () => void {
  return el => {
    const ends = refs.map(ref => ref(el) ?? (() => ref(null)))
    return () => {
      for (const end of ends) end()
    }
  }
}
