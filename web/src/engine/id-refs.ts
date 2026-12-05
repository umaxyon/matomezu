// 常駐が AI の頼みの引数の id の先頭 8 文字を完全な id に直すのに引く、引数の中の id の入る所（idRef の印の所と、許可スコープが名乗る引数。core/def/action.ts の actionIdShape）
import { actionIdShape } from "../core/def/action"
import { idRefPaths } from "../core/id-ref"
import type { Assembled } from "../store/plugin"
import { parseOr } from "./wire"

// engine.ts の matomezuActionIdPaths の中身: アクション action の引数 args（JSON）の中の、id の入る所の道（並びの中は番号）の並び（JSON）。無いアクションなら空
export function actionIdPathsOf(of: Assembled, action: string, args: string): string {
  const catalog = of.catalog.core
  const def = catalog.actions.get(action)
  if (!def) return "[]"
  const value = parseOr(args)
  const paths = new Set(idRefPaths(actionIdShape(def, value, catalog), value).map(p => JSON.stringify(p)))
  return `[${[...paths].join(",")}]`
}
