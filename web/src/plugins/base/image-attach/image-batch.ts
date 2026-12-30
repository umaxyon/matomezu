// 1 回に足した画像のまとまり（置き始めと置き終わりを、同じ物かで見分ける）と、その枚数
export interface ImageBatch {
  readonly count: number
}

// まとまりの並び batches の画像の数
export const imagesIn = (batches: readonly ImageBatch[]): number => batches.reduce((sum, b) => sum + b.count, 0)

// まとまりの並び batches の、batch を置き始めた（running が真）か、置き終えたあとの並び（並びに無い物を置き終えたら、同じ並びのまま）
export function batchesAfter(
  batches: readonly ImageBatch[],
  batch: ImageBatch,
  running: boolean,
): readonly ImageBatch[] {
  if (running) return [...batches, batch]
  return batches.includes(batch) ? batches.filter(b => b !== batch) : batches
}
