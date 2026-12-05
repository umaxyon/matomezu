// 常駐が AI の頼みの引数の id の頭を完全な id に直すのに引く、引数の中の id の入る所（idRef の印の所と、許可スコープが名乗る引数）
import { idRefPaths } from "../core/id-ref"
import type { Assembled } from "../store/plugin"
import { parseOr } from "./wire"

// 許可スコープ（permissionScope）の、id の入る引数の名前を名乗る項目（creates は作る物の名前なので数えない）
const SCOPE_ID_KEYS = ["page", "pages", "item", "items", "entry", "entries", "book", "books", "into"] as const

// engine.ts の matomezuActionIdPaths の中身: アクション action の引数 args（JSON）の中の、id の入る所の道（並びの中は番号）の並び（JSON）。無いアクションなら空
export function actionIdPathsOf(of: Assembled, action: string, args: string): string {
  const catalog = of.catalog.core
  const def = catalog.actions.get(action)
  if (!def) return "[]"
  const value = parseOr(args)
  const paths = idRefPaths(def.describeArgs?.(catalog) ?? def.args, value)
  const scope = def.permissionScope
  if (typeof scope === "object" && scope !== null && typeof value === "object" && value !== null) {
    const a = value as Record<string, unknown>
    for (const key of SCOPE_ID_KEYS) {
      const name = (scope as Record<string, unknown>)[key]
      if (typeof name !== "string") continue
      const v = a[name]
      if (typeof v === "string") paths.push([name])
      else if (Array.isArray(v))
        v.forEach((x, i) => {
          if (typeof x === "string") paths.push([name, i])
        })
    }
  }
  return JSON.stringify(paths)
}
