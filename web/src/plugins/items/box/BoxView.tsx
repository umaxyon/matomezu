// 箱のアイテムのビュー（箱と内包ボックス）: ブロックの並びを、縦の位置（size.ts の vAlignOf）に置く。
// 並びは base の BlocksView で、枠と余白の内側に描く（ブロックごとの列の幅で折り返して高さに収めた行と、間の区切り線）。
// 箱にテーマ（theme）を当てていれば、そのテーマの箱のテーマキー（塗り・線・文字・角の丸み・影・角の折り返し）で描く。ページのタイプが使えないテーマならページのテーマのまま。
// 色（color）があれば、塗りと文字のテーマキーをその色で上書きする（paint.ts）

import type { CSSProperties } from "react"
import type { ItemProps } from "../../../plugin-api"
import type { ItemViewProps } from "../../../plugin-api/ui"
import type { Block } from "../../base"
import { BlocksView, NO_THEME, useThemeVars } from "../../base/ui"
import styles from "./BoxView.module.css"
import { type BOX, BOX_TOKENS } from "./box"
import { paintVars } from "./paint"
import { boxTextArea, vAlignOf } from "./size"

type BoxProps = ItemProps<typeof BOX.id>

export function BoxView({
  props,
  content,
  size,
  hasChildren,
}: ItemViewProps<BoxProps, { readonly blocks?: readonly Block[] }>) {
  const blocks = content.blocks ?? []
  const theme = props.theme
  const vars = useThemeVars(theme ?? NO_THEME, BOX_TOKENS)
  return (
    <div className={styles.frame} style={vars} data-theme={theme}>
      <div
        className={styles.box}
        style={paintVars(props.color) as CSSProperties}
        data-valign={vAlignOf(props.vAlign, blocks, hasChildren)}
        data-color={props.color}
      >
        <BlocksView blocks={blocks} {...boxTextArea(size)} lineColor="var(--box-line)" />
      </div>
    </div>
  )
}
