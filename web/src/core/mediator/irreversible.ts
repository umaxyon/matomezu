// 戻せないタイプ（table.ts の IrreversibleTypeDef）を答える所: 画面の履歴の irreversibleRowsIn が、入れない行を選ぶのに使う
import type { CoreCatalog } from "../core-catalog"

// 戻せないタイプを引く表（機能台帳のうち、それだけ）
export type IrreversibleTable = Pick<CoreCatalog, "irreversibleTypes">

// ページのタイプ type が、戻せないタイプか
export const isIrreversible = (catalog: IrreversibleTable, type: string): boolean => catalog.irreversibleTypes.has(type)

// 戻せないタイプが 1 つでもあるか
export const anyIrreversible = (catalog: IrreversibleTable): boolean => catalog.irreversibleTypes.size > 0
