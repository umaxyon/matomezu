// アクションの答えの結果を使う: 画面で先に行えたなら今、常駐へ送った（SENT_TO_HOST）なら常駐が行った後で、結果を渡す。
// 断られたかも使うなら whenAnswered（画面で断られたなら今、送ったなら常駐の断りで）

import { SENT_TO_HOST } from "../../../store/actions"

// perform の答え（store/actions.ts の Performed）の形。行えたか断られたかで分けた後の答えも渡せる
type Answer<R> =
  | { ok: false }
  | { ok: true; result: R }
  | { ok: true; result: typeof SENT_TO_HOST; confirmed: Promise<{ ok: true; result: R } | { ok: false }> }

// perform の答え done が行えたなら、結果で fn を呼ぶ（断られたら呼ばない。送ったなら、常駐が行ったとき。常駐が断れば呼ばない）
export function whenPerformed<R>(done: Answer<R>, fn: (result: Exclude<R, typeof SENT_TO_HOST>) => void): void {
  if (!done.ok) return
  if (!("confirmed" in done)) {
    if (done.result !== SENT_TO_HOST) fn(done.result as Exclude<R, typeof SENT_TO_HOST>)
    return
  }
  void done.confirmed.then(d => {
    if (d.ok) fn(d.result as Exclude<R, typeof SENT_TO_HOST>)
  })
}

// 断り（画面で行って断られた Refused と、常駐の断り HostRefused に共通の所）
type Refusal = { ok: false; reason: string; kind?: string | symbol; permission?: string | symbol }
type Settled<R> = { ok: true; result: R } | Refusal

// perform の答え done が、行えたか断られたかが決まったら answered を呼ぶ: 画面で先に行えた・断られたなら今、常駐へ送ったなら常駐の答えで
export function whenAnswered<R>(
  done: Settled<R> | { ok: true; result: typeof SENT_TO_HOST; confirmed: Promise<Settled<R>> },
  answered: (settled: Settled<Exclude<R, typeof SENT_TO_HOST>>) => void,
): void {
  if (done.ok && "confirmed" in done) {
    void done.confirmed.then(d => answered(d as Settled<Exclude<R, typeof SENT_TO_HOST>>))
    return
  }
  answered(done as Settled<Exclude<R, typeof SENT_TO_HOST>>)
}
