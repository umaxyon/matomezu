// ページとフォルダの表を、行ごとの置き直す値（core/patch.ts の Patch）で置き直す（行ごとに当てるだけ。確かめて置き直すのは base の restoredTables）

import type { Library } from "./folders"
import { applyPatch, type Patch } from "./patch"

// ページとフォルダごとの置き直す値（id → Patch。core/patch.ts。足すなら set、無くすなら absent）
export interface RowPatches {
  pages: Readonly<Record<string, Patch>>
  folders: Readonly<Record<string, Patch>>
}

// 表 table の、patches に挙げた id の物を置き直した表（何も変わらなければ table のまま）
export function patched<T>(
  table: Readonly<Record<string, T>>,
  patches: Readonly<Record<string, Patch>>,
): Readonly<Record<string, T>> {
  let next: Record<string, T> | undefined
  for (const [id, p] of Object.entries(patches)) {
    const now = table[id]
    const to = applyPatch(now, p) as T | undefined
    if (to === now) continue
    next ??= { ...table }
    if (to === undefined) delete next[id]
    else next[id] = to
  }
  return next ?? table
}

// 表 tables の、patches に挙げたページとフォルダだけを置き直した表（行ごとに当てるだけで、エントリとその中身の食い違いは直さない）
export const withRowsPatched = (tables: Library, patches: RowPatches): Library => ({
  pages: patched(tables.pages, patches.pages),
  folders: patched(tables.folders, patches.folders),
})
