// チケットスクリーンの右の領域: 出し入れする枠と、その中の本文の枠（4 つの並べ方・最大化・編集とプレビュー）とアンサーシートの枠
import { type ComponentType, useMemo, useState } from "react"
import { type ItemPage, pageType } from "../../../plugin-api"
import { PluginViewBoundary, useCoreCatalog, useMessages, useUiCatalog, useUserSetting } from "../../../plugin-api/ui"
import { NO_ANSWER, wordLinksOf } from "../../base"
import {
  ActionButton,
  EmojiText,
  MARKDOWN_PANE_MODE_ICONS,
  MarkdownDocumentView,
  MaxButton,
  markdownDocumentOnSkin,
  TextArea,
  useBookOpenChoice,
  useMarkdownDocument,
} from "../../base/ui"
import type { By } from "../by"
import { kit } from "../kit"
import type { TicketScreenState } from "."
import { SHEET_STATES, type SheetBubble } from "./sheets"
import styles from "./TicketScreen.module.css"
import { useTicketRefs } from "./useTicketRefs"
import { whenOf } from "./view"
import { WriterBird } from "./WriterBird"

const MODES = [
  { mode: "source-only", label: "Source only" },
  { mode: "split-row", label: "Side by side" },
  { mode: "split-column", label: "Top and bottom" },
  { mode: "rendered-only", label: "Preview only" },
] as const

// 右の領域の枠: 閉じている間は右へ出し、操作も読み上げも受けない
export function Side({
  open,
  title,
  className,
  children,
}: {
  open: boolean
  title: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={`${styles.side} ${className ?? ""}`} data-open={open} inert={!open} aria-label={title}>
      {children}
    </section>
  )
}

// 本文の枠: 帯（題・4 つの並べ方・最大化）と、編集（原文）とプレビュー
export function BodyPanes({
  ticket,
  body,
  mode,
  maximized,
  canEdit,
  onMode,
  onMaximize,
  onEditing,
  onBody,
}: {
  ticket: string
  body: string
  mode: TicketScreenState["mode"]
  maximized: boolean
  canEdit: boolean
  onMode: (mode: TicketScreenState["mode"]) => void
  onMaximize: () => void
  onEditing: (on: boolean) => void
  onBody: (body: string) => void
}) {
  const t = useMessages(kit)
  const [composing, setComposing] = useState<string | null>(null) // 変換中の字（変換が決まるまで送らない）
  const document = useMarkdownDocument(body, ticket)
  // 本文の文中のチケットの番号は、今あるチケットのときだけリンクにする（原文は変えない）
  const refs = useTicketRefs(ticket)
  const wordLinks = useMemo(() => wordLinksOf(document, refs.find), [document, refs.find])
  const softBreak = useUserSetting("@matomezu/base:soft-break") === "space" ? "space" : "line-break"
  return (
    <>
      <div className={styles.band}>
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
        <MaxButton maximized={maximized} onToggle={onMaximize} />
      </div>
      <div className={styles.panes} data-mode={mode}>
        {mode !== "rendered-only" ? (
          <TextArea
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
          <div className={styles.preview}>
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
    </>
  )
}

// アンサーシートを開いた枠（右の領域の上に重ねる）: クエスチョンの名前・問うた AI の鳥・開いた時刻・様子と、閉じるボタン。
// 下に、クエスチョンのページを順に、番号と、そのページのプレゼンテーションのビューの定義の ANSWER_VIEW（無ければページの名前だけ）で縦に並べる。
// 答えている間は［答える］で、ブックのクエスチョンを開く（ここでは答えない）
export function AnswerSheetSide({
  bubble,
  pages,
  by,
  onClose,
}: {
  bubble: SheetBubble
  pages: readonly ItemPage[]
  by: By | undefined
  onClose: () => void
}) {
  const t = useMessages(kit)
  const { sheet, title } = bubble
  // ［答える］: 作業ブックのページ一覧と同じく、「開く／分割で開く」でクエスチョンの最初のページを開く（チケットスクリーンを残す）
  const choice = useBookOpenChoice({ book: sheet.book, ...(pages[0] ? { page: pages[0].id } : {}), keepHere: true })
  return (
    <>
      <div className={styles.band}>
        <span className={styles.bandTitle}>
          <EmojiText text={t("「{title}」", { title })} />
        </span>
        {by && <WriterBird by={by} />}
        <span className={styles.questionMeta}>
          {whenOf(sheet.openedAt)} {t(SHEET_STATES[sheet.state])}
        </span>
        <span className={styles.bandEnd}>
          <button type="button" className={styles.close} onClick={onClose}>
            {t("Close")}
          </button>
        </span>
      </div>
      <ol className={styles.answers}>
        {pages.map((page, i) => (
          <li key={page.id} className={styles.answerRow}>
            <span className={styles.answerCount}>{i + 1}</span>
            <PageAnswer page={page} answer={page.id in sheet.answers ? sheet.answers[page.id] : NO_ANSWER} />
          </li>
        ))}
      </ol>
      {sheet.state === "answering" && (
        <div className={styles.answerButtons}>
          <ActionButton primary onClick={choice.onClick}>
            {t("Answer")}
          </ActionButton>
          {choice.bubble}
        </div>
      )}
    </>
  )
}

// クエスチョンのページ 1 枚と答え: そのタイプのプレゼンテーションのビューの定義の ANSWER_VIEW で描く（無ければページの名前だけ）
function PageAnswer({ page, answer }: { page: ItemPage; answer: unknown }) {
  const catalog = useCoreCatalog()
  const ui = useUiCatalog()
  const presentation = pageType(catalog, page.type).presentation
  const View = ui.presentationViews.get(presentation)?.[ANSWER_VIEW]
  if (!View)
    return (
      <span className={styles.answerTitle}>
        <EmojiText text={page.title} />
      </span>
    )
  // 答えのビューが投げたら、その 1 枚にだけ止めた印を出す
  return (
    <PluginViewBoundary
      origin={{ plugin: ui.presentationOwners.get(presentation) ?? presentation, kind: ANSWER_VIEW, id: presentation }}
    >
      <View page={page} answer={answer} />
    </PluginViewBoundary>
  )
}

// チケットスクリーンが、ワーカーブックのクエスチョンを右の枠に縮めて並べるための拡張ポイントの名前
const ANSWER_VIEW = kit.name("answer-view")

declare module "../../../core/catalog" {
  interface PresentationViewExtras {
    // クエスチョンのページ 1 枚と、アンサーシートのそのページの答え（答えていなければ base の NO_ANSWER）を、読むだけに縮めて描くビュー。
    // 書いていないタイプのページは、右の枠に名前だけを出す
    "@matomezu/taskboard:answer-view"?: ComponentType<{ page: ItemPage; answer: unknown }>
  }
}
