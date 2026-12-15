// 見出しのビュー: 改行で分けた行を、字の大きさ fontSize の太字で上から並べる（heading.ts の headingLines。折り返さない）。
// 見出しを置いたとき・ダブルクリックしたとき・選んで Enter を押したとき、字をその場で書く（heading-write.ts。Enter は自分の要素が名乗るキーの範囲で受け、
// 1 つだけ選ばれたときに焦点がどこにも無ければ自分に入れる。書いている間は、行の代わりに入力Formを描き、Enter で改行する）
import { useEffect, useRef } from "react"
import { type ItemProps, NO_STAGE } from "../../../plugin-api"
import { type ItemViewProps, useActions, useCommand, useMessages, useStagePick } from "../../../plugin-api/ui"
import { NO_DRAFT } from "../../base"
import {
  inTextAssist,
  NO_WRITING,
  onPressAnywhere,
  RichInput,
  type RichInputHandle,
  RichText,
  useInPlaceInput,
} from "../../base/ui"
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
  const { select } = useActions()
  const start = useCommand(HEADING_WRITE_START.id)
  const writing = stage.only && headingWriting(stage.editing)
  const input = useInPlaceInput(kit, HEADING_DRAFT, {
    target: writing ? id : NO_WRITING,
    active: writing,
    keyScope: HEADING_WRITE_KEY_SCOPE.id,
    commit: HEADING_WRITE_END.id,
    multiline: true,
  })
  // 1 つだけ選ばれたとき、どこにも焦点が無ければ自分に焦点を入れる（Enter で字を書き始められるように）。書き終えたときも戻す
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!stage.only || writing) return
    const now = document.activeElement
    if (!now || now === document.body) root.current?.focus({ preventScroll: true })
  }, [stage.only, writing])
  // 入力Formと入力Form の補助の外を押したら、選びが替わるより先に書き終える
  const editor = useRef<RichInputHandle>(null)
  const settle = useRef(input.settle)
  settle.current = input.settle
  useEffect(() => {
    if (!writing) return
    return onPressAnywhere((e: globalThis.PointerEvent) => {
      const at = e.target instanceof Element ? e.target : null
      if (at && (editor.current?.element?.contains(at) || inTextAssist(at))) return
      settle.current()
    })
  }, [writing])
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
          value={input.text === NO_DRAFT ? props.text : input.text}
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
