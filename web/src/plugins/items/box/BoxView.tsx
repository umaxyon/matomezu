// 箱のアイテムのビュー（箱と内包ボックス）: ブロックの並びを、縦の位置（size.ts の vAlignOf）に置く。
// 並びは base の BlocksView で、枠と余白の内側に描く（ブロックごとの列の幅で折り返して高さに収めた行と、間の区切り線）。
// 箱にテーマ（theme）を当てていれば、そのテーマの箱のテーマキー（塗り・線・文字・角の丸み・影・角の折り返し）で描く。ページのタイプが使えないテーマならページのテーマのまま。
// 色（color）があれば、塗りと文字のテーマキーをその色で上書きする（paint.ts）。
// ブロックは 2 段で選ぶ（select.ts）: 箱かそのブロックを選んでいる間に、ブロックを押して動かさずに離すと、そのブロックを選ぶ（押すことは紙へも渡し、箱を運べる）。
// 箱だけを選んでいる間は箱のバーを、箱のブロックを 1 つだけ選んでいる間はブロックのバー（BoxBars.tsx）と、ブロックの列の幅を変えるつまみを出す。
// 一番下に足すブロックを書いている間は、箱のバーの代わりに、そのブロックのバーを出す。
// 選択に従う右サイドパネルが開いている間（選びは付ける先を選ぶ物になる）は、バーとつまみを出さず（付ける先の鳥を隠さない）、
// Mod でブロックを押すと、箱に置き換えずにそのまま足す・外す（紙へは渡さない）。
// ブロックにはアンカーを付ける（そばにスタンドを立て、伝言やマークを付けられる）。押すと並びに焦点が入り、選んだブロックを Delete・Backspace で消せる。
// ブロックをダブルクリックするか、選んで Enter を押すと、そのブロックをその場で書く（in-place.ts。書いている間は、そのブロックの行の代わりに BlockWriter を描く）。
// ＋文追加と、箱を置いたときは、一番下に足すブロックを書く。書き終えたら並びに焦点を戻す（続けて Enter で書ける）

import { type CSSProperties, type PointerEvent, useEffect, useRef } from "react"
import { findShape, type ItemProps, NO_ITEM, NO_PAGE, NO_STAGE, NO_STATE } from "../../../plugin-api"
import {
  type ItemViewProps,
  useActions,
  useCommand,
  useCoreCatalog,
  usePage,
  usePluginState,
  useResetPluginState,
  useSetPluginState,
  useStage,
} from "../../../plugin-api/ui"
import { type Block, DRAG_START, FULL_WIDTH, toggledSelection } from "../../base"
import {
  BlocksView,
  modPressed,
  NO_THEME,
  type RichInputHandle,
  useAnchorRef,
  useFollowsSelection,
  useThemeVars,
} from "../../base/ui"
import { writingDraft } from "./actions"
import { BlockWriter, NEW_BLOCK_ID, newBlockOf } from "./BlockWriter"
import { BlockBar, BoxBar } from "./BoxBars"
import styles from "./BoxView.module.css"
import { ADDED_WRITE, BLOCK_WRITE, type BOX, BOX_BLOCKS_SCOPE, BOX_TOKENS, PLACED_WRITE } from "./box"
import { BOX_SET_BLOCK } from "./commands"
import { addLookOf, type BlockLookProps, BOX_ADD_LOOK, BOX_WRITE_START } from "./in-place"
import { kit } from "./kit"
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
  const stored = content.blocks ?? []
  const theme = props.theme
  const vars = useThemeVars(theme ?? NO_THEME, BOX_TOKENS)
  const anchor = useAnchorRef()
  const { select } = useActions()
  const at = useStage()
  const selection = at === NO_STAGE ? [] : at.selection
  const pans = at !== NO_STAGE && at.pans
  const followed = useFollowsSelection()
  const press = useRef<Press | null>(null)
  const setBlock = useCommand(BOX_SET_BLOCK.id)
  const start = useCommand(BOX_WRITE_START.id)
  const only = selection.length === 1 ? selection[0] : undefined
  const editing = at === NO_STAGE ? "none" : at.editing
  // その場で書いているブロック（今あるブロックか、一番下に足すブロック。書いていなければ undefined）
  const adding = only === id && (editing === ADDED_WRITE || editing === PLACED_WRITE)
  const writing = editing === BLOCK_WRITE && stored.some(b => b.id === only) ? only : adding ? NEW_BLOCK_ID : undefined
  // 足すブロックの見え方（書いていない間に残っていれば消す）
  const addLook = usePluginState(kit, BOX_ADD_LOOK)
  const setAddLook = useSetPluginState(kit, BOX_ADD_LOOK)
  const resetAddLook = useResetPluginState(kit, BOX_ADD_LOOK)
  const { align, lines } = addLookOf(addLook, id)
  const staleLook = !adding && addLook !== NO_STATE && addLook.box === id
  useEffect(() => {
    if (staleLook) resetAddLook()
  }, [staleLook, resetAddLook])
  // 足すブロックは、書き始めから 1 行ぶんの場所をとる（下書きに空のブロックを足して箱を伸ばす。伸ばすまで、足すブロックの書く入力Formは描かれない。
  // そのあとの下書きは BlockWriter が作る）
  const catalog = useCoreCatalog()
  const page = usePage()
  const { previewEditing } = useActions()
  const drafted = stored.some(b => b.id === NEW_BLOCK_ID)
  useEffect(() => {
    if (!adding || drafted || page === NO_PAGE) return
    const now = findShape(page, id)
    const committed = now === NO_ITEM ? [] : ((now.shape as { blocks?: readonly Block[] }).blocks ?? [])
    const draft = writingDraft(catalog, page, id, [...committed, newBlockOf("", { align, lines })])
    if (draft) previewEditing(draft)
  }, [adding, drafted, page, catalog, id, align, lines, previewEditing])
  // 下書きが届くまでも、一番下に描く
  const blocks =
    adding && !stored.some(b => b.id === NEW_BLOCK_ID) ? [...stored, newBlockOf("", { align, lines })] : stored
  const editor = useRef<RichInputHandle>(null)
  const list = useRef<HTMLDivElement>(null)
  // 書き終えたら、焦点が外へ行っていなければ並びに戻す
  const wrote = useRef(false)
  useEffect(() => {
    if (writing !== undefined) wrote.current = true
    else if (wrote.current) {
      wrote.current = false
      const now = document.activeElement
      if (!now || now === document.body) list.current?.focus()
    }
  }, [writing])
  const ids = blocks.map(b => b.id)
  const blockAttrs = (block: string) => ({
    ref: anchor(block),
    "data-selected": selection.includes(block),
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (followed && e.button === 0 && !pans && modPressed(e)) {
        e.stopPropagation()
        press.current = null
        select(toggledSelection(selection, block))
        return
      }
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
    onDoubleClick: (e: { stopPropagation(): void }) => {
      e.stopPropagation()
      if (pans || block === writing) return
      select([block])
      start.run()
    },
  })
  const vAlign = vAlignOf(props.vAlign, blocks, hasChildren)
  // バーを出すブロック（選んでいるブロックか、足すブロック）
  const chosen = adding ? blocks.find(b => b.id === NEW_BLOCK_ID) : stored.find(b => b.id === only)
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
          attrs={{ "data-key-scope": BOX_BLOCKS_SCOPE, tabIndex: -1, ref: list }}
          {...(chosen && setBlock.enabled && writing === undefined && !followed ? { grips: chosen.id } : {})}
          {...(writing !== undefined
            ? {
                editor: {
                  block: writing,
                  node: <BlockWriter box={id} block={writing} draftKey={adding ? id : writing} editor={editor} />,
                },
              }
            : {})}
          onWidth={(block, width) =>
            setBlock.run({ box: id, block, props: { width: width === FULL_WIDTH ? null : width } })
          }
        />
      </div>
      {only === id && !adding && !followed && <BoxBar box={id} vAlign={vAlign} />}
      {chosen && !followed && (
        <BlockBar
          box={id}
          block={chosen}
          {...(writing === chosen.id ? { editor } : {})}
          {...(adding
            ? {
                onLook: (to: Partial<BlockLookProps>) =>
                  setAddLook({ box: id, align, ...(lines ? { lines } : {}), ...to }),
              }
            : {})}
        />
      )}
    </div>
  )
}
