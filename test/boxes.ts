// 名前の付いた箱を置く・読む・書き換える手伝い（単体テストが使う）。箱の名前は最初のブロックの文字
import type { Block } from "../web/src/plugins/base/text/blocks"
import type { newStore } from "./support"

type Store = Pick<ReturnType<typeof newStore>, "actions">
type On = { page: string }

export const BOX = "@matomezu/box:shape-box"
export const NEST_BOX = "@matomezu/box:shape-nest-box"

// 箱 id のブロックの並び（文字 texts を上から。ブロックの id は箱の id から）
export const blocksOf = (id: string, ...texts: string[]): Block[] =>
  texts.map((text, i) => ({ id: `${id}-b${i}`, text, align: "left" }))

// 置いた箱のデータ（ページに直に書く見本。label があれば、それを文字にしたブロックを 1 つ持つ）
export function boxData(id: string, x: number, y: number, label = "", rest: Record<string, unknown> = {}) {
  return { id, item: BOX, x, y, props: {}, ...(label ? { blocks: blocksOf(id, label) } : {}), ...rest }
}

// 形 shape の名前（最初のブロックの文字。無ければ空）
export const boxLabel = (shape: unknown): string =>
  ((shape as { blocks?: readonly Block[] } | undefined)?.blocks ?? [])[0]?.text ?? ""

// 箱を置き（item-place の引数 args。item が無ければ内包ボックス）、label があればブロックを 1 つ足す（同じ処理の中なので、画面の履歴の段は 1 つ）。
// 答えは item-place の答え（ブロックを足せなければ、その断り）
export function placeBox(store: Store, args: Record<string, unknown>, label: string, on: On) {
  const placed = store.actions.perform(
    "@matomezu/paper:item-place",
    { item: NEST_BOX, ...args } as never,
    on,
  ) as ReturnType<Store["actions"]["perform"]> & { result?: { item?: string } }
  if (!placed.ok || !label) return placed
  const box = (placed.result as { item: string }).item
  const added = store.actions.perform("@matomezu/box:block-add", { box, props: { text: label } }, on)
  return added.ok ? placed : added
}

// 箱 box の名前を label にするアクション（最初のブロックを書き換える。ブロックが無ければ足す）の引数
export function renameArgs(shape: unknown, box: string, label: string) {
  const first = ((shape as { blocks?: readonly Block[] }).blocks ?? [])[0]
  return first
    ? { action: "@matomezu/box:block-update" as const, args: { box, block: first.id, props: { text: label } } }
    : { action: "@matomezu/box:block-add" as const, args: { box, props: { text: label } } }
}
