// 箱のブロックをその場で書く入力Form（in-place.ts の、書いている間だけ描く）: 折り返すブロックは複数行（Enter は改行）、1 行のブロックは 1 行（貼り付けた改行は空白）。書いている字は BOX_DRAFT に置き、
// 書いている字で箱がどうなるか（actions.ts の writingDraft）を、その場の編集の下書きにする（紙は下書きを重ねて描き、下の形を押して見せる）。
// 箱が収まらなくなる字（下の形が押せない）は受け付けない。書いている間は、箱にも編集ロックを掛ける（ブロックには選んでいる物として掛かる）。
// 入力Formとバーの外を押したら、選びが替わるより先に、書いた字のまま終える

import { type Ref, useEffect, useRef } from "react"
import { findShape, NO_ITEM, NO_PAGE } from "../../../plugin-api"
import { useActions, useCoreCatalog, useMessages, usePage, usePluginState } from "../../../plugin-api/ui"
import { type Block, NO_DRAFT, textForLines } from "../../base"
import { RichInput, type RichInputHandle, useEditLock, useInPlaceInput } from "../../base/ui"
import { writingDraft } from "./actions"
import { BOX_BAR_ATTR } from "./BoxBars"
import styles from "./BoxView.module.css"
import type { BoxShape } from "./box"
import { addLookOf, type BlockBarLook, BOX_ADD_LOOK, BOX_DRAFT, BOX_WRITE_END, BOX_WRITE_KEY_SCOPE } from "./in-place"
import { kit } from "./kit"

// まだ無いブロックを書いている間、下書きの並びの一番下に置くブロックの id（ブロックの id には使わない形）
export const NEW_BLOCK_ID = kit.name("new-block")

const NO_BLOCKS: readonly Block[] = []

// 下書きの並びの一番下に置く、まだ無いブロック（字 text・見え方 look）
export const newBlockOf = (text: string, look: BlockBarLook): Block => ({ id: NEW_BLOCK_ID, text, ...look })

export function BlockWriter({
  box,
  block,
  draftKey,
  editor,
}: {
  box: string
  block: string // 書くブロックの id（まだ無いブロックなら NEW_BLOCK_ID）
  draftKey: string // BOX_DRAFT の target（ブロックを書くならブロックの、足すブロックなら箱の id）
  editor?: Ref<RichInputHandle>
}) {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const page = usePage()
  const { previewEditing } = useActions()
  const found = page === NO_PAGE ? NO_ITEM : findShape(page, box)
  const blocks: readonly Block[] = found === NO_ITEM ? NO_BLOCKS : ((found.shape as BoxShape).blocks ?? NO_BLOCKS)
  const adding = block === NEW_BLOCK_ID
  const look = addLookOf(usePluginState(kit, BOX_ADD_LOOK), box)
  const { align, lines } = adding ? look : (blocks.find(b => b.id === block) ?? look)
  const input = useInPlaceInput(kit, BOX_DRAFT, {
    target: draftKey,
    active: true,
    keyScope: BOX_WRITE_KEY_SCOPE.id,
    commit: BOX_WRITE_END.id,
    multiline: lines !== "single",
  })
  useEditLock(page === NO_PAGE ? "" : page.id, page === NO_PAGE ? [] : [box])
  const initial = adding ? "" : (blocks.find(b => b.id === block)?.text ?? "")
  const text = textForLines(input.text === NO_DRAFT ? initial : input.text, lines)

  // 書いている間に 1 行にしたら、書いている字の改行も空白にする（折り返すに戻しても改行は戻らない）
  const typedText = input.text
  const onChange = input.input.onChange
  useEffect(() => {
    if (lines === "single" && typedText !== NO_DRAFT && typedText.includes("\n"))
      onChange(textForLines(typedText, lines))
  }, [lines, typedText, onChange])

  // 字 next で書いたときの下書き（収まらなければ null）
  const draftWith = (next: string) => {
    if (page === NO_PAGE) return null
    const written = adding
      ? [...blocks, newBlockOf(next, { align, lines })]
      : blocks.map(b => (b.id === block ? { ...b, text: next } : b))
    return writingDraft(catalog, page, box, written)
  }

  // 下書きを作り直す: 足すブロックは横の寄せや、折り返すか 1 行かを替えたとき（書き始めの下書きは BoxView が作る）。
  // 書いている字があれば、確定した箱のブロックが替わったとき（書いている間にバーで寄せを替えたなど）も
  const redraft = useRef(draftWith)
  redraft.current = draftWith
  const textNow = useRef(text)
  textNow.current = text
  const typed = input.text !== NO_DRAFT
  const first = useRef(true)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 寄せと確定したブロックが替わったときに作り直す
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    if (!adding && !typed) return
    const draft = redraft.current(textNow.current)
    if (draft) previewEditing(draft)
  }, [adding, align, lines, blocks, previewEditing])

  // 入力Formとバーの外を押したら、選びが替わるより先に書き終える
  const field = useRef<HTMLDivElement | null>(null)
  const settle = useRef(input.settle)
  settle.current = input.settle
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null
      if (at && (field.current?.contains(at) || at.closest(`[${BOX_BAR_ATTR}]`))) return
      settle.current()
    }
    document.addEventListener("pointerdown", down, true)
    return () => document.removeEventListener("pointerdown", down, true)
  }, [])

  return (
    <div ref={field} className={styles.writer}>
      <RichInput
        {...input.input}
        {...(editor ? { ref: editor } : {})}
        value={text}
        label={t("Write block")}
        className={styles.writerInput}
        accepts={next => draftWith(next) !== null}
        onChange={next => {
          input.input.onChange(next)
          const draft = draftWith(next)
          if (draft) previewEditing(draft)
        }}
      />
    </div>
  )
}
