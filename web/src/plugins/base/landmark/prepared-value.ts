// ランドマークの準備で、自分の値（宣言の値など）に value を入れ、戻す関数を返す（read で今の値を読み、set で書く）。
// 戻すのは、今の値が入れた値のままのときだけ（準備のあいだに利用者が替えていれば触らない）。もう value なら何もしない
import { sameData } from "../../../core/same"

export function putForLandmark<T>(read: () => T, set: (value: T) => void, value: T): () => void {
  const was = read()
  if (sameData(was, value)) return () => {}
  set(value)
  return () => {
    if (sameData(read(), value)) set(was)
  }
}
