// チケットスクリーンの右の領域: 出し入れする枠と、その中の本文の枠（4 つの並べ方・最大化・編集とプレビュー）とアンサーシートの枠
import { useEffect, useMemo, useState } from "react"
import { NO_RECORD, type RecordOf } from "../../../plugin-api"
import { RECORD_WAITING, useMessages, useSettings, useUserSetting } from "../../../plugin-api/ui"
import { dateTimeText, wordLinksOf } from "../../base"
import {
  ActionButton,
  HiddenPaneScope,
  IconButton,
  LoadingArea,
  MARKDOWN_PANE_MODE_ICONS,
  MarkdownDocumentView,
  MaxButton,
  markdownDocumentOnSkin,
  OneLineText,
  TextArea,
  useAnchorsScroll,
  useBookOpenChoice,
  useMarkdownDocument,
  useScreenRegionRef,
} from "../../base/ui"
import type { By } from "../by"
import { kit } from "../kit"
import type { TICKET } from "../ticket"
import type { TicketScreenState } from "."
import { SHEET_STATES, type SheetBubble } from "./sheets"
import styles from "./TicketScreen.module.css"
import { useTicketRefs } from "./useTicketRefs"
import { WriterBird } from "./WriterBird"

const MODES = [
  { mode: "source-only", label: "Source only" },
  { mode: "split-row", label: "Side by side" },
  { mode: "split-column", label: "Top and bottom" },
  { mode: "rendered-only", label: "Preview only" },
] as const

// 右の領域の枠: 閉じている間は右へ出す。閉じている間と、上にほかの枠が重なっている間（covered）は、操作も読み上げも受けず、
// 中の物も画面区画も名乗らない（名乗ったままだと、隠れた物の伝言が出る）
export function Side({
  open,
  covered = false,
  title,
  className,
  children,
}: {
  open: boolean
  covered?: boolean
  title: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section
      className={`${styles.side} ${className ?? ""}`}
      data-open={open}
      inert={!open || covered}
      aria-hidden={!open || covered}
      aria-label={title}
    >
      <HiddenPaneScope shown={open && !covered}>{children}</HiddenPaneScope>
    </section>
  )
}

// 本文の枠: 帯（題・4 つの並べ方・最大化）と、編集（原文）とプレビュー。本文が届くまでは、灰色の面に読み込み中と出す
export function BodyPanes({
  back,
  ticket,
  record,
  mode,
  maximized,
  canEdit,
  onMode,
  onMaximize,
  onEditing,
  onBody,
}: {
  back: React.ReactNode
  ticket: string
  record: RecordOf<typeof TICKET.id> | typeof RECORD_WAITING | typeof NO_RECORD // 本文まで全部のレコード
  mode: TicketScreenState["mode"]
  maximized: boolean
  canEdit: boolean
  onMode: (mode: TicketScreenState["mode"]) => void
  onMaximize: () => void
  onEditing: (on: boolean) => void
  onBody: (body: string) => void
}) {
  const t = useMessages(kit)
  return (
    <>
      <div className={styles.band}>
        {back}
        <span className={styles.bandTitle}>{t("Body")}</span>
        <div className={styles.modes} role="toolbar" aria-label={t("How to show the body")}>
          {MODES.map(m => (
            <button
              key={m.mode}
              type="button"
              className={styles.mode}
              aria-label={t(m.label)}
              title={t(m.label)}
              aria-pressed={mode === m.mode}
              onClick={() => onMode(m.mode)}
            >
              {MARKDOWN_PANE_MODE_ICONS[m.mode]}
            </button>
          ))}
        </div>
        {!back && <MaxButton maximized={maximized} onToggle={onMaximize} />}
      </div>
      {record === RECORD_WAITING ? <LoadingArea /> : null}
      {record === NO_RECORD ? <p className={styles.empty}>{t("The body cannot be read")}</p> : null}
      {record !== RECORD_WAITING && record !== NO_RECORD ? (
        <HeldBody
          ticket={ticket}
          body={record.body}
          mode={mode}
          canEdit={canEdit}
          onEditing={onEditing}
          onBody={onBody}
        />
      ) : null}
    </>
  )
}

// 届いた本文 body の、編集（原文）とプレビュー。編集している間に本文を持たなくなったら（つなぎ直しで抜いた行に戻った）、編集を終える
function HeldBody({
  ticket,
  body,
  mode,
  canEdit,
  onEditing,
  onBody,
}: {
  ticket: string
  body: string
  mode: TicketScreenState["mode"]
  canEdit: boolean
  onEditing: (on: boolean) => void
  onBody: (body: string) => void
}) {
  const t = useMessages(kit)
  const scroll = useAnchorsScroll(kit.name("ticket-body"))
  const source = useScreenRegionRef(kit.name("ticket-body-source"))
  const [composing, setComposing] = useState<string | null>(null) // 変換中の字（変換が決まるまで送らない）
  const document = useMarkdownDocument(body, ticket)
  // 本文の文中のチケットの番号は、今あるチケットのときだけリンクにする（原文は変えない）
  const refs = useTicketRefs(ticket)
  const wordLinks = useMemo(() => wordLinksOf(document, refs.find), [document, refs.find])
  const softBreak = useUserSetting("@matomezu/base:soft-break") === "space" ? "space" : "line-break"
  // 外れる入力欄は、フォーカスが外れた事を知らせない
  useEffect(() => () => onEditing(false), [onEditing])
  return (
    <div className={styles.panes} data-mode={mode}>
      {mode !== "rendered-only" ? (
        <TextArea
          ref={source}
          className={styles.source}
          aria-label={t("Body (markdown)")}
          readOnly={!canEdit}
          value={composing ?? body}
          onFocus={() => canEdit && onEditing(true)}
          onBlur={() => onEditing(false)}
          onCompositionStart={e => setComposing(e.currentTarget.value)}
          onCompositionEnd={e => {
            setComposing(null)
            onBody(e.currentTarget.value)
          }}
          onChange={e => (composing !== null ? setComposing(e.target.value) : onBody(e.target.value))}
        />
      ) : null}
      {mode !== "source-only" ? (
        <div ref={scroll} className={styles.preview}>
          {body ? (
            <div className={styles.markdown} style={markdownDocumentOnSkin()}>
              <MarkdownDocumentView
                document={document}
                softBreak={softBreak}
                wordLinks={wordLinks}
                onWordLink={refs.open}
              />
            </div>
          ) : (
            <p className={styles.empty}>{t("No body")}</p>
          )}
        </div>
      ) : null}
    </div>
  )
}

// アンサーシートを開いた枠（右の領域の上に重ねる）: クエスチョンの名前・問うた AI の鳥・開いた時刻・様子と、閉じるボタン。
// 下に、クエスチョンのページを順に、番号と、そのページのプレゼンテーションのビューの定義の ANSWER_VIEW（無ければページの名前だけ）で縦に並べる。
// 枠の全体は、アンサーシートごとの画面区画（ほかのクエスチョンに替えると、付けた伝言は出ない）。
// 答えている間は［答える］で、ブックのクエスチョンを開く（ここでは答えない）
export function AnswerSheetSide({
  back,
  bubble,
  firstPage,
  by,
  onClose,
  children,
}: {
  back: React.ReactNode
  bubble: SheetBubble
  firstPage: string | undefined // クエスチョンの最初のページの id（［答える］が開く。控えなら無い）
  by: By | undefined
  onClose: () => void
  children: React.ReactNode // 問いのページと答え
}) {
  const { lang } = useSettings()
  const t = useMessages(kit)
  const { sheet, state, title } = bubble
  const region = useScreenRegionRef(kit.name(`ticket-question-${sheet.id}`))
  // ［答える］: 作業ブックのページ一覧と同じく、「開く／分割で開く」でクエスチョンの最初のページを開く（チケットスクリーンを残す）
  const choice = useBookOpenChoice({
    book: sheet.book,
    ...(firstPage === undefined ? {} : { page: firstPage }),
    keepHere: true,
  })
  return (
    <div ref={region} className={styles.questionPane}>
      <div className={styles.band}>
        {back}
        <OneLineText className={styles.bandTitle} text={t("「{title}」", { title })} />
        {by && <WriterBird by={by} />}
        <span className={styles.questionMeta}>
          {dateTimeText(sheet.openedAt, lang)} {t(SHEET_STATES[state])}
        </span>
        {!back && (
          <span className={styles.bandEnd}>
            {/* 右上にはしおりがぶら下がるので、その右に収まる幅にする */}
            <IconButton label={t("Close")} onClick={onClose}>
              ×
            </IconButton>
          </span>
        )}
      </div>
      {children}
      {state === "answering" && (
        <div className={styles.answerButtons}>
          <ActionButton primary onClick={choice.onClick}>
            {t("Answer")}
          </ActionButton>
          {choice.bubble}
        </div>
      )}
    </div>
  )
}
