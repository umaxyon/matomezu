// テーマキーの値を、ビューで使う CSS の値にする

import { ownTokenVarName, tokenVarName } from "../../../core/def/theme"
import { splitId } from "../../../core/names"

// テーマキーの値を使う CSS の値（ビューの style や属性に書く）: 土台のテーマキーは var(--theme-…)、プラグインのテーマキーは自分の見た目の中の var(--<名前>)
export const themeVar = (id: string): string =>
  `var(${splitId(id).owner === null ? tokenVarName(id) : ownTokenVarName(id)})`
