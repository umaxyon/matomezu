// 右クリックで押した物から決める付ける先（AI に伝えるスタンドが使う）
import type { Anchors } from "../../../core/annotation"

// 並び ids の後ろに last を足した、結び付く物の id の並び
function anchorsEndingWith(ids: readonly string[], last: string): Anchors {
  const [first, ...rest] = ids
  return first === undefined ? [last] : [first, ...rest, last]
}

// 付ける先: 押した物が選んでいる物のうちなら、選んでいる物の全部（押した物を最後にして、出す物は押した物のそばに出す）、でなければ押した物だけ
export function anchorsFor(clicked: string, selection: readonly string[]): Anchors {
  return anchorsEndingWith(selection.includes(clicked) ? selection.filter(s => s !== clicked) : [], clicked)
}
