// 見出しのビュー: 改行で分けた行を、字の大きさ fontSize の太字で上から並べる（heading.ts の headingLines。折り返さない）。
// 見出しを置いたとき・ダブルクリックしたとき・選んで Enter を押したとき、字をその場で書く（heading-write.ts。Enter は自分の要素が名乗るキーの範囲で受け、
// 1 つだけ選ばれたときに焦点がどこにも無ければ自分に入れる。書いている間は、行の代わりに入力Formを描き、Enter で改行する）。
// 書いている字（変換中の字も）はその場の編集の下書きにし、紙が選択の枠を字に合わせて描く（入力Form は枠を持たない）
import { useLayoutEffect } from "react"
import { findShape, type ItemProps, NO_ITEM, NO_PAGE, NO_STAGE } from "../../../plugin-api"
import { type ItemViewProps, useActions, useCommand, useMessages, usePage, useStagePick } from "../../../plugin-api/ui"
import { NO_DRAFT } from "../../base"
import { NO_WRITING, NOT_COMPOSING, RichInput, RichText, useInPlaceFocus, useInPlaceInput } from "../../base/ui"
import styles from "./HeadingView.module.css"
import { type HEADING, HEADING_LINE_HEIGHT, headingLines } from "./heading"
import {
  HEADING_DRAFT,
  HEADING_KEY_SCOPE,
  HEADING_WRITE_END,
  HEADING_WRITE_KEY_SCOPE,
  HEADING_WRITE_START,
  headingWriting,
} from "./heading-write"
import { kit } from "./kit"

type Props = ItemProps<typeof HEADING.id>

export function HeadingView({ id, props }: ItemViewProps<Props>) {
  const t = useMessages(kit)
  const stage = useStagePick(at => ({
    only: at !== NO_STAGE && at.selection.length === 1 && at.selection[0] === id,
    editing: at === NO_STAGE ? "none" : at.editing,
    pans: at !== NO_STAGE && at.pans,
  }))
  const page = usePage()
  const { select, previewEditing } = useActions()
  const start = useCommand(HEADING_WRITE_START.id)
  const writing = stage.only && headingWriting(stage.editing)
  const input = useInPlaceInput(kit, HEADING_DRAFT, {
    target: writing ? id : NO_WRITING,
    active: writing,
    keyScope: HEADING_WRITE_KEY_SCOPE.id,
    commit: HEADING_WRITE_END.id,
    multiline: true,
  })
  // props は下書きを重ねた後の物なので、入力Form の元の字は確定したページから読む（下書きの字を渡すと、変換中に描き直される）
  const found = page === NO_PAGE ? NO_ITEM : findShape(page, id)
  const saved = found === NO_ITEM ? props.text : (found.shape.props as Props).text
  const text = input.text === NO_DRAFT ? saved : input.text
  const shown = input.composing === NOT_COMPOSING ? text : input.composing
  useLayoutEffect(() => {
    if (writing) previewEditing({ item: id, props: { text: shown } })
  }, [writing, shown, id, previewEditing])
  const { root, editor } = useInPlaceFocus({ only: stage.only, writing, settle: input.settle })
  const lineHeight = props.fontSize * HEADING_LINE_HEIGHT
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ダブルクリックで字を書くのは、選んで Enter でもできる
    <div
      ref={root}
      className={styles.heading}
      style={{ fontSize: props.fontSize, lineHeight: `${lineHeight}px` }}
      data-key-scope={HEADING_KEY_SCOPE.id}
      tabIndex={-1}
      onDoubleClick={() => {
        if (stage.pans || !start.shown || !start.enabled) return
        select([id])
        start.run()
      }}
    >
      {writing ? (
        <RichInput
          marks="rich"
          ref={editor}
          {...input.input}
          className={styles.editor}
          style={{ whiteSpace: "pre" }}
          label={t("Heading")}
          value={text}
        />
      ) : (
        headingLines(props).map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 行は改行で分けた順の並びで、並べ替えない
          <div key={i} style={{ height: lineHeight }}>
            <RichText line={line} />
          </div>
        ))
      )}
    </div>
  )
}
