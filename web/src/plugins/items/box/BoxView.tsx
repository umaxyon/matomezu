// 箱のアイテムのビュー（箱と内包ボックス）: ブロックの並びを、縦の位置（size.ts の vAlignOf）に置く。
// 並びは base の BlocksView で、枠と余白の内側に描く（ブロックごとの列の幅で折り返して高さに収めた行と、間の区切り線）。
// 箱にテーマ（theme）を当てていれば、そのテーマの箱のテーマキー（塗り・線・文字・角の丸み・影・角の折り返し）で描く。ページのタイプが使えないテーマならページのテーマのまま。
// 色（color）があれば、塗りと文字のテーマキーをその色で上書きする（paint.ts）。
// ブロックは 2 段で選ぶ（select.ts）: 箱かそのブロックを選んでいる間に、ブロックを押して動かさずに離すと、そのブロックを選ぶ（押すことは紙へも渡し、箱を運べる）。
// 箱だけを選んでいる間は箱のバーを、箱のブロックを 1 つだけ選んでいる間はブロックのバー（BoxBars.tsx）と、ブロックの列の幅を変えるつまみを出す。
// ブロックにはアンカーを付ける（そばにスタンドを立て、伝言やマークを付けられる）。押すと並びに焦点が入り、選んだブロックを Delete・Backspace で消せる

import { type CSSProperties, type PointerEvent, useRef } from "react"
import { type ItemProps, NO_STAGE } from "../../../plugin-api"
import { type ItemViewProps, useActions, useCommand, useStage } from "../../../plugin-api/ui"
import { type Block, DRAG_START, FULL_WIDTH } from "../../base"
import { BlocksView, modPressed, NO_THEME, useAnchorRef, useThemeVars } from "../../base/ui"
import { BlockBar, BoxBar } from "./BoxBars"
import styles from "./BoxView.module.css"
import { type BOX, BOX_BLOCKS_SCOPE, BOX_TOKENS } from "./box"
import { BOX_SET_BLOCK } from "./commands"
import { paintVars } from "./paint"
import { selectsBlock } from "./select"
import { boxTextArea, vAlignOf } from "./size"

type BoxProps = ItemProps<typeof BOX.id>

// ブロックを押したときに覚えておく物: ポインタ・押した所・離したらブロックを選ぶか
interface Press {
  pointer: number
  x: number
  y: number
  selects: boolean
}

export function BoxView({
  id,
  props,
  content,
  size,
  hasChildren,
}: ItemViewProps<BoxProps, { readonly blocks?: readonly Block[] }>) {
  const blocks = content.blocks ?? []
  const theme = props.theme
  const vars = useThemeVars(theme ?? NO_THEME, BOX_TOKENS)
  const anchor = useAnchorRef()
  const { select } = useActions()
  const at = useStage()
  const selection = at === NO_STAGE ? [] : at.selection
  const pans = at !== NO_STAGE && at.pans
  const press = useRef<Press | null>(null)
  const setBlock = useCommand(BOX_SET_BLOCK.id)
  const ids = blocks.map(b => b.id)
  const blockAttrs = (block: string) => ({
    ref: anchor(block),
    "data-selected": selection.includes(block),
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      press.current =
        e.button === 0 && !pans
          ? {
              pointer: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              selects: selectsBlock(selection, id, ids, modPressed(e)),
            }
          : null
    },
    onPointerUp: (e: PointerEvent<HTMLDivElement>) => {
      const p = press.current
      press.current = null
      if (!p?.selects || p.pointer !== e.pointerId) return
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) >= DRAG_START) return
      select([block])
    },
  })
  const vAlign = vAlignOf(props.vAlign, blocks, hasChildren)
  const only = selection.length === 1 ? selection[0] : undefined
  const chosen = blocks.find(b => b.id === only)
  return (
    <div className={styles.frame} style={vars} data-theme={theme}>
      <div
        className={styles.box}
        style={paintVars(props.color) as CSSProperties}
        data-valign={vAlign}
        data-color={props.color}
      >
        <BlocksView
          blocks={blocks}
          {...boxTextArea(size)}
          lineColor="var(--box-line)"
          blockAttrs={blockAttrs}
          attrs={{ "data-key-scope": BOX_BLOCKS_SCOPE, tabIndex: -1 }}
          {...(chosen && setBlock.enabled ? { grips: chosen.id } : {})}
          onWidth={(block, width) =>
            setBlock.run({ box: id, block, props: { width: width === FULL_WIDTH ? null : width } })
          }
        />
      </div>
      {only === id && <BoxBar box={id} vAlign={vAlign} />}
      {chosen && <BlockBar box={id} block={chosen} />}
    </div>
  )
}
