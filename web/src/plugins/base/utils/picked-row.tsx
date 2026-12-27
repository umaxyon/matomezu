// 選んでいる物の行の印。行を描くビューが付け、行の並びを入れた物が、選んでいる行を見えるところまで送る（行と入れ物が別のプラグインの物でもよい）

// 行の要素に付ける印（picked は、その行の物を選んでいるか）
export const pickedRowProps = (picked: boolean) => ({ "data-picked-row": picked })

// 要素 within の中の、選んでいる物の行を、見えるところまで送る（無ければ何もしない）
export function showPickedRow(within: Element): void {
  within.querySelector('[data-picked-row="true"]')?.scrollIntoView({ block: "nearest" })
}
