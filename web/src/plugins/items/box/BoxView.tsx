// 箱のアイテムのビュー（箱と内包ボックス）: ブロックの並びを、縦の位置（size.ts の vAlignOf）に置く。
// 並びは base の BlocksView で、枠と余白の内側に描く（ブロックごとの列の幅で折り返して高さに収めた行と、間の区切り線）。
// 箱にテーマ（theme）を当てていれば、そのテーマの箱のテーマキー（塗り・線・文字・角の丸み・影・角の折り返し）で描く。ページのタイプが使えないテーマならページのテーマのまま。
// 色（color）があれば、塗りと文字か、枠線だけなら線のテーマキーを上書きする（paint.ts）。
// ブロックは 2 段で選ぶ（select.ts）: 箱かそのブロックを選んでいる間に、ブロックを押して動かさずに離すと、そのブロックを選ぶ（押すことは紙へも渡し、箱を運べる）。
// 箱だけを選んでいる間は箱のバーを、箱のブロックを 1 つだけ選んでいる間はブロックのバー（BoxBars.tsx）と、ブロックの列の幅を変えるつまみを出す。
// 一番下に足すブロックを書いている間は、箱のバーの代わりに、そのブロックのバーを出す。
// ブロックにはアンカーを付ける（そばにスタンドを立て、伝言やマークを付けられる）。押すと並びに焦点が入り、選んだブロックを Delete・Backspace で消せる。
// ブロックをダブルクリックするか、選んで Enter を押すと、そのブロックをその場で書く（in-place.ts。書いている間は、そのブロックの行の代わりに BlockWriter を描く）。
// ＋文追加と、箱を置いたときは、一番下に足すブロックを書く。書き終えたら並びに焦点を戻す（続けて Enter で書ける）。
// 箱は、選んでいる物とその場の編集のうち自分の箱の分が変わったときだけ描き直す（ほかの箱を選んでも描き直さない）

import { type CSSProperties, memo, type PointerEvent, useEffect, useRef } from "react"
import { findShape, type ItemProps, NO_ITEM, NO_PAGE, NO_STAGE, NO_STATE } from "../../../plugin-api"
import {
  type ItemViewProps,
  useActions,
  useCommand,
  useCoreCatalog,
  usePage,
  usePluginState,
  useResetPluginState,
  useStagePick,
} from "../../../plugin-api/ui"
import { type Block, DRAG_START, FULL_WIDTH, serviceIconOf } from "../../base"
import {
  BlocksView,
  modPressed,
  NO_THEME,
  type RichInputHandle,
  ServiceIconView,
  useAnchorRef,
  useStableHandlers,
  useThemeVars,
} from "../../base/ui"
import { writingDraft } from "./actions"
import { BlockWriter, NEW_BLOCK_ID, newBlockOf } from "./BlockWriter"
import { BlockBar, BoxBar } from "./BoxBars"
import styles from "./BoxView.module.css"
import { ADDED_WRITE, BLOCK_WRITE, BOX_BLOCKS_SCOPE, BOX_TOKENS, type NEST_BOX, PLACED_WRITE } from "./box"
import { BOX_SET_BLOCK } from "./commands"
import { addLookOf, type BlockBarLook, BOX_ADD_LOOK, BOX_SET_ADD_LOOK, BOX_WRITE_START } from "./in-place"
import { kit } from "./kit"
import { paintVars } from "./paint"
import { selectsBlock } from "./select"
import { BOX_ICON_SIDE, type BoxBlock, blockPosition, boxLayout, boxTextArea, textInsets, vAlignOf } from "./size"

type BoxProps = ItemProps<typeof NEST_BOX.id>

// ブロックを押したときに覚えておく物: ポインタ・押した所・離したらブロックを選ぶか
interface Press {
  pointer: number
  x: number
  y: number
  selects: boolean
}

// 選んでいる 1 つが、この箱でもそのブロックでもないとき
const NOT_OWN: unique symbol = Symbol("not own")

// 箱のビュー: 向け先のステージから、自分の箱の分だけを選んで読み、本体に渡す
type ViewProps = ItemViewProps<BoxProps, { readonly blocks?: readonly BoxBlock[] }>
export function NestBoxView(view: ViewProps) {
  return <BoxView {...view} nest />
}
export function BoxView(view: ViewProps & { nest?: boolean }) {
  const { id, content } = view
  const blocks = [...(content.blocks ?? []).map(b => b.id), NEW_BLOCK_ID]
  const own = new Set([id, ...blocks])
  const stage = useStagePick<Pick<BodyProps, "picked" | "onlyOwn" | "only" | "editing" | "pans">>(at => {
    const selection = at === NO_STAGE ? NO_SELECTION : at.selection
    const only = selection.length === 1 ? selection[0] : undefined
    return {
      picked: selection.filter(s => own.has(s)).join("\n"),
      onlyOwn: selectsBlock(selection, id, blocks, false),
      only: only !== undefined && own.has(only) ? only : NOT_OWN,
      editing: at === NO_STAGE ? "none" : at.editing,
      pans: at !== NO_STAGE && at.pans,
    }
  })
  // 押せるかが選んでいる物で変わるコマンドは、ここで読み、本体には同じ受け口のまま渡す（選んでいる物が変わると、ここは描き直す）
  const start = useCommand(BOX_WRITE_START.id)
  const setAddLook = useCommand(BOX_SET_ADD_LOOK.id)
  const commands = useStableHandlers<BoxCommands>({
    startWrite: () => start.run(),
    setAddLook: (look: Partial<BlockBarLook>) => setAddLook.run({ box: id, look }),
  })
  return <BoxBody {...view} commands={commands} {...stage} />
}

const NO_SELECTION: readonly string[] = []

type BoxCommands = {
  startWrite(): void // 選んでいる 1 つのブロックを書き始める（BOX_WRITE_START）
  setAddLook(look: Partial<BlockBarLook>): void // 足すブロックの見え方を替える（BOX_SET_ADD_LOOK）
}

interface BodyProps extends ViewProps {
  nest?: boolean
  picked: string // 選んでいる物のうち、この箱とそのブロック（改行でつないだ物）
  onlyOwn: boolean // 選んでいる物が、この箱とそのブロックだけか（何かを選んでいるとき。Mod を押さずに押せばブロックを選ぶ。select.ts の selectsBlock）
  only: string | typeof NOT_OWN // 1 つだけ選んでいる物が、この箱かそのブロックなら、その id（でなければ NOT_OWN）
  editing: string // ステージのその場の編集
  pans: boolean
  commands: BoxCommands
}

const BoxBody = memo(function BoxBody({
  id,
  props,
  content,
  size,
  hasChildren,
  nest,
  picked,
  onlyOwn,
  only: onlyId,
  editing,
  pans,
  commands,
}: BodyProps) {
  const stored = content.blocks ?? []
  const catalog = useCoreCatalog()
  const theme = props.theme
  const outline = props.fillMode === "outline"
  const vars = useThemeVars(theme ?? NO_THEME, BOX_TOKENS)
  const anchor = useAnchorRef()
  const { select } = useActions()
  const selected = new Set(picked === "" ? [] : picked.split("\n"))
  const press = useRef<Press | null>(null)
  const setBlock = useCommand(BOX_SET_BLOCK.id)
  const only = onlyId === NOT_OWN ? undefined : onlyId
  // その場で書いているブロック（今あるブロックか、一番下に足すブロック。書いていなければ undefined）
  const adding = only === id && (editing === ADDED_WRITE || editing === PLACED_WRITE)
  const writing = editing === BLOCK_WRITE && stored.some(b => b.id === only) ? only : adding ? NEW_BLOCK_ID : undefined
  // 足すブロックの見え方（書いていない間に残っていれば消す）
  const addLook = usePluginState(kit, BOX_ADD_LOOK)
  const resetAddLook = useResetPluginState(kit, BOX_ADD_LOOK)
  const { align, lines, vAlign: position } = addLookOf(addLook, id)
  const staleLook = !adding && addLook !== NO_STATE && addLook.box === id
  useEffect(() => {
    if (staleLook) resetAddLook()
  }, [staleLook, resetAddLook])
  // 足すブロックは、書き始めから 1 行ぶんの場所をとる（下書きに空のブロックを足して箱を伸ばす。伸ばすまで、足すブロックの書く入力Formは描かれない。
  // そのあとの下書きは BlockWriter が作る）
  const drafted = stored.some(b => b.id === NEW_BLOCK_ID)
  // 下書きが届くまでも、一番下に描く
  const blocks =
    adding && !stored.some(b => b.id === NEW_BLOCK_ID)
      ? [...stored, newBlockOf("", { align, lines, vAlign: position })]
      : stored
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
  const blockAttrs = (block: string) => ({
    ref: anchor(block),
    "data-selected": selected.has(block),
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      press.current =
        e.button === 0 && !pans
          ? {
              pointer: e.pointerId,
              x: e.clientX,
              y: e.clientY,
              selects: !modPressed(e) && onlyOwn,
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
      commands.startWrite()
    },
  })
  const inset = textInsets(props)
  const edge = outline ? 0 : 1
  const vAlign = vAlignOf(props.vAlign, blocks, hasChildren || !!props.icon)
  // バーを出すブロック（選んでいるブロックか、足すブロック）
  const chosen = adding ? blocks.find(b => b.id === NEW_BLOCK_ID) : stored.find(b => b.id === only)
  const area = boxTextArea(size, props)
  // 列幅のつまみも、選んだブロックが使える幅で動かす。
  const offset = props.icon && chosen && blockPosition(chosen, props.vAlign) === "top" ? BOX_ICON_SIDE : 0
  return (
    <div className={styles.frame} style={vars} data-theme={theme} data-outline={outline || undefined}>
      {adding && !drafted && <AddingDraft box={id} align={align} lines={lines} position={position} />}
      <div
        className={styles.box}
        style={
          {
            padding: `${inset.y - edge}px ${inset.x - edge}px`,
            ...paintVars(props.color, props.fillMode),
            ...(outline && { "--outline-width": `${props.outlineWidth ?? 1}px` }),
          } as CSSProperties
        }
        data-valign={vAlign}
        data-color={props.color}
      >
        <BlocksView
          blocks={blocks}
          inner={area.inner - offset}
          least={area.least - offset}
          maxH={area.maxH}
          layout={shown => boxLayout(shown, area.inner, area.least, area.maxH, props)}
          lineColor="var(--box-line)"
          blockAttrs={blockAttrs}
          attrs={{ "data-key-scope": BOX_BLOCKS_SCOPE, tabIndex: -1, ref: list }}
          {...(chosen && setBlock.enabled && writing === undefined ? { grips: chosen.id } : {})}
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
      {props.icon && (
        <div className={styles.icon}>
          <ServiceIconView icon={serviceIconOf(catalog, props.icon)} side={BOX_ICON_SIDE} />
        </div>
      )}
      {only === id && !adding && <BoxBar box={id} vAlign={vAlign} individual={blocks.some(b => b.vAlign)} />}
      {chosen && (
        <BlockBar
          box={id}
          block={chosen}
          {...(nest && { position: blockPosition(chosen, vAlign) })}
          {...(writing === chosen.id ? { editor } : {})}
          {...(adding
            ? {
                onLook: commands.setAddLook,
              }
            : {})}
        />
      )}
    </div>
  )
})

// 足すブロックの下書きを、書き始めに 1 度だけ作る（足すブロックを書き始めた箱だけが、ページを読む）
function AddingDraft({
  box,
  align,
  lines,
  position,
}: {
  box: string
  align: Block["align"]
  lines: Block["lines"]
  position: BoxBlock["vAlign"]
}) {
  const catalog = useCoreCatalog()
  const page = usePage()
  const { previewEditing } = useActions()
  useEffect(() => {
    if (page === NO_PAGE) return
    const now = findShape(page, box)
    const committed = now === NO_ITEM ? [] : ((now.shape as { blocks?: readonly BoxBlock[] }).blocks ?? [])
    const draft = writingDraft(catalog, page, box, [...committed, newBlockOf("", { align, lines, vAlign: position })])
    if (draft) previewEditing(draft)
  }, [page, catalog, box, align, lines, position, previewEditing])
  return null
}
