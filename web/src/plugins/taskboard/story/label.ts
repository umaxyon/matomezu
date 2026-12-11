// ストーリーの番号の見せ方: ストーリープレフィクスに、番号を 2 桁に 0 で埋めてつなぐ。例 S01（プロジェクトの種類も読むので、ストーリーの種類とは別のファイルに置く）
export const storyLabel = (prefix: string, number: number): string => `${prefix}${String(number).padStart(2, "0")}`
