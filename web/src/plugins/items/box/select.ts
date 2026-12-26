// 箱のブロックの選び方（データを書き換えない計算）: 箱は 2 段で選ぶ。箱を選んでいない間は、ブロックを押すと箱を選ぶ（紙が選ぶ）。
// 箱か、その箱のブロックを選んでいる間に、ブロックを押して動かさずに離すと、そのブロックだけを選ぶ
import { type ItemPage, walkShapes } from "../../../plugin-api"
import type { Block } from "../../base"
import { BOX, type BoxShape, NEST_BOX } from "./box"

// 選択 selection のときに、箱 box（ブロックの id の並び blocks）のブロックを押して離したら、そのブロックを選ぶか（選択に足す・外す押しなら選ばない。紙の選び方に任せる）
export const selectsBlock = (
  selection: readonly string[],
  box: string,
  blocks: readonly string[],
  additive: boolean,
): boolean => !additive && selection.length > 0 && selection.every(id => id === box || blocks.includes(id))

// 選んでいる物が、ページの 1 つの箱のブロックだけなら、その箱とブロック（でなければ null）
export function selectedBlocks(
  page: ItemPage,
  selection: readonly string[],
): { box: string; blocks: readonly string[] } | null {
  if (selection.length === 0) return null
  for (const { shape } of walkShapes(page)) {
    if (shape.item !== BOX.id && shape.item !== NEST_BOX.id) continue
    const ids = (((shape as BoxShape).blocks ?? []) as readonly Block[]).map(b => b.id)
    if (selection.every(id => ids.includes(id))) return { box: shape.id, blocks: selection }
  }
  return null
}
