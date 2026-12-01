// 箱のブロックをその場で書き終えたときにすること（データを書き換えない計算）。書く先は、今あるブロックか、まだ無いブロック（＋文追加・置いた直後。一番下に足す）。
// 記号だけで字の無い本文（**** など）は空とみなす。空にしたブロックは消し、置いた直後の箱がブロックの無いまま終われば箱ごと消す。まだ無いブロックを空のまま終えたら何もしない
import { type Block, parseRich, plainOf } from "../../base"

// まだ無いブロックを書いているときの書く先
export const NEW_BLOCK: unique symbol = Symbol("new block")
export type WriteTarget = { block: string } | { block: typeof NEW_BLOCK }

export type WriteEnd =
  | { kind: "update"; block: string; text: string }
  | { kind: "add"; text: string }
  | { kind: "remove"; block: string }
  | { kind: "remove-box" }
  | { kind: "none" }

const isEmpty = (text: string) => parseRich(text).every(l => plainOf(l) === "")

// 箱のブロック blocks のうち target を、字 text（書き換えていなければ null）で書き終えたときにすること。placed は置いた直後の箱を書いているか
export function writeEnd(
  blocks: readonly Block[],
  target: WriteTarget,
  text: string | null,
  placed: boolean,
): WriteEnd {
  if (target.block === NEW_BLOCK) {
    if (text !== null && !isEmpty(text)) return { kind: "add", text }
    return placed && blocks.length === 0 ? { kind: "remove-box" } : { kind: "none" }
  }
  const id = target.block
  const old = blocks.find(b => b.id === id)
  if (!old) return { kind: "none" }
  const written = text ?? old.text
  if (isEmpty(written)) return placed && blocks.length === 1 ? { kind: "remove-box" } : { kind: "remove", block: id }
  return written === old.text ? { kind: "none" } : { kind: "update", block: id, text: written }
}

// 書く先の id の並び ids（まだ無いブロックを書いているなら、その分を一番下に数える）で、今の書く先 at から step（1 は次、-1 は前）だけ巡った先の番号（端からは反対の端へ）
export function cycled(count: number, at: number, step: 1 | -1): number {
  return (at + step + count) % count
}
