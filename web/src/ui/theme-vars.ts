// テーマの値（base の book-look/tokens.ts の resolveTokens が決める、明暗ごとの色 Shades）を CSS 変数にする。変数の名前は tokenVarName（core/def/theme.ts）。
// 明暗で違う色は light-dark() にする。どちらの色で描くかは、ページを描く所が置く color-scheme（ページの明暗。base の book-look/tokens.ts の pageSchemeOf）で決まり、
// アイテムに当てたテーマもそれを受け継ぐ（スキンの明暗には従わない）
import { type CSSProperties, createElement, type ReactNode, useMemo } from "react"
import type { CoreCatalog } from "../core/core-catalog"
import { ownTokenVarName, ownTokenVarsOf, tokenVarName } from "../core/def/theme"
import { splitId } from "../core/names"
import type { Shades } from "../core/theme"
import { scopeTokenIds } from "../core/token-scope"
import { useCatalog } from "./store-context"

// short に入れたテーマキーは --<名前> にも置く（アイテムが自分のテーマを持つとき、そのアイテムの要素に置く）
export function themeVars(tokens: Readonly<Record<string, Shades>>, short?: ReadonlySet<string>): CSSProperties {
  const vars = Object.entries(tokens).flatMap(([id, { light, dark }]) => {
    const value = light === dark ? light : `light-dark(${light}, ${dark})`
    return short?.has(id)
      ? [
          [tokenVarName(id), value],
          [ownTokenVarName(id), value],
        ]
      : [[tokenVarName(id), value]]
  })
  return Object.fromEntries(vars) as CSSProperties
}

// 定義 def（アイテム・ページのタイプなど。本当の id）のプラグインのテーマキー（宣言した物と名指した物。core/token-scope.ts）を、--<名前> で読めるようにする値。
// プラグインの見た目を描く所（紙のアイテムの枠・つなぐもののビューなど）が、その要素の style に置く
export function useTokenScope(def: string): CSSProperties {
  const catalog = useCatalog().core
  return useMemo(() => tokenScopeOf(catalog, def), [catalog, def])
}

// useTokenScope の値を、機能台帳 catalog から求める（フックの外で、定義があるときだけ求める所が使う）
export function tokenScopeOf(catalog: CoreCatalog, def: string): CSSProperties {
  const owner = splitId(def).owner
  if (owner === null) return {}
  return ownTokenVarsOf(scopeTokenIds(catalog, owner)) as CSSProperties
}

// 定義 def のプラグインのテーマキーを --<名前> で読める範囲（箱を作らない要素で包む）。紙が、つなぐもののビューと重ねるコンポーネントを包むのに使う
export function TokenScope({ def, children }: { def: string; children: ReactNode }) {
  return createElement("div", { style: { display: "contents", ...useTokenScope(def) } }, children)
}
