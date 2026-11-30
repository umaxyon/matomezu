// クエスチョンのビュー（プレゼンテーション question）: ステージに紙を置かず、クエスチョンのページを上から順に、何問目かと名前・質問文・選択肢（推しには ★）・図（スクラップボックス）・補足を書くテキストForm・ボタンで描く。
// 答えは、このクエスチョンの一番あとに開いたアンサーシート（base）に貯める。選択肢は押すたびに、補足のテキストFormは離れたときに answer-sheet-answer で書く。
// 最後の問いで［次へ］を押すと、問いごとの答えを 1 行ずつ並べた確かめの画面にし、［サブミット］で送る（answer-sheet-settle）。［キャンセル］はこのクエスチョン全部をやめる。
// 答えているシートが無ければ（まだ問われていない・送った・キャンセルした・取り下げた）、シートの答えを読むだけで見せる。
// 右クリックで、メニュー（question-context。画面の分割・スクリーンを閉じるなど）を開く（書く所のほか）。
// サブミットしたら、様子の行の右に、クエスチョンの在るワーカーブックの作業のレコードへのリンク（base の WorkRecordLink）を出す
import { type MouseEvent, useEffect, useState } from "react"
import { findPage, type ItemPage, NO_BINDER, NO_BOOK, NO_PAGE, pagesIn } from "../../../../plugin-api"
import {
  useActions,
  useAllowedOn,
  useCommand,
  useContextMenu,
  useMessages,
  useRecords,
  useShownBook,
  useShownPage,
} from "../../../../plugin-api/ui"
import { ANSWER_SHEET, type AnswerSheet, latestAnswerSheet, NO_ANSWER_SHEET } from "../../../base"
import { ActionButton, ScrapView, WorkRecordLink } from "../../../base/ui"
import { pressed, written } from "../answering"
import { kit } from "../kit"
import { type Answer, answerIn, choicesOf, QUESTION_CONTEXT, questionOf, SCRAP_BOX } from "../question"
import styles from "./QuestionView.module.css"

// ページを開くコマンドと、アンサーシートに答えを書く・決着させるアクション（base）
const PAGE_OPEN = "@matomezu/base:page-open"
const ANSWER = "@matomezu/base:answer-sheet-answer"
const SETTLE = "@matomezu/base:answer-sheet-settle"

// クエスチョン（バインダ）の id と、その中のページ（並びの順）
interface BinderEntry {
  id: string
  pages: readonly ItemPage[]
}

export function QuestionView() {
  const page = useShownPage()
  const book = useShownBook()
  if (page === NO_PAGE || book === NO_BOOK) return null
  const found = findPage(book, page.id)
  if (found === NO_PAGE || found.binder === NO_BINDER) return null
  // ページが替われば、問いの画面に戻す（確かめの画面かは、ページごとに持つ）
  const binder = { id: found.binder.id, pages: pagesIn(book, found.binder.id) }
  return <Question key={page.id} book={book.id} binder={binder} page={page} />
}

function Question({ book, binder, page }: { book: string; binder: BinderEntry; page: ItemPage }) {
  const sheets = useRecords(ANSWER_SHEET.id, { where: [{ key: "binder", eq: binder.id }] })
  const sheet = latestAnswerSheet(sheets)
  const [reviewing, setReviewing] = useState(false)
  const open = sheet !== NO_ANSWER_SHEET && sheet.state === "answering" ? sheet : NO_ANSWER_SHEET
  const openMenu = useContextMenu(QUESTION_CONTEXT)
  // 書く所の右クリックは、文字の右クリックのまま
  const menu = (e: MouseEvent) => {
    if (e.target instanceof HTMLTextAreaElement) return
    openMenu(e, {})
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div className={styles.question} onContextMenu={menu}>
      <div className={styles.sheet}>
        <SheetState book={book} sheet={sheet} />
        {reviewing && open !== NO_ANSWER_SHEET ? (
          <Review book={book} binder={binder} sheet={open} back={() => setReviewing(false)} />
        ) : (
          <Asked book={book} binder={binder} page={page} sheet={sheet} review={() => setReviewing(true)} />
        )}
      </div>
    </div>
  )
}

// シートの様子の 1 行（答えている間は出さない）。サブミットしたら、右にブック book の作業のレコード（チケットなど）へのリンクを出す
function SheetState({ book, sheet }: { book: string; sheet: AnswerSheet | typeof NO_ANSWER_SHEET }) {
  const t = useMessages(kit)
  if (sheet !== NO_ANSWER_SHEET && sheet.state === "answering") return null
  const text =
    sheet === NO_ANSWER_SHEET
      ? t("Not asked yet")
      : sheet.state === "submitted"
        ? t("Submitted")
        : sheet.state === "cancelled"
          ? t("Cancelled")
          : t("Withdrawn by the AI")
  return (
    <p className={styles.state} data-state={sheet === NO_ANSWER_SHEET ? "none" : sheet.state}>
      <span>{text}</span>
      {sheet !== NO_ANSWER_SHEET && sheet.state === "submitted" ? <WorkRecordLink book={book} /> : null}
    </p>
  )
}

// 1 つの問い
function Asked({
  book,
  binder,
  page,
  sheet,
  review,
}: {
  book: string
  binder: BinderEntry
  page: ItemPage
  sheet: AnswerSheet | typeof NO_ANSWER_SHEET
  review: () => void
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const openPage = useCommand(PAGE_OPEN)
  const answering = sheet !== NO_ANSWER_SHEET && sheet.state === "answering" ? sheet : NO_ANSWER_SHEET
  // 答えを書けるか（行えなければ、押す・書くを始めない）
  const allowed = useAllowedOn(
    ANSWER,
    { book, page: page.id },
    answering === NO_ANSWER_SHEET ? undefined : { record: answering.id },
  ).ok
  const open = allowed ? answering : NO_ANSWER_SHEET
  const answer = answerIn(sheet === NO_ANSWER_SHEET ? undefined : sheet.answers[page.id])
  const choices = choicesOf(page)
  const scrap = (page.items ?? []).find(i => i.item === SCRAP_BOX)
  const at = binder.pages.findIndex(p => p.id === page.id)
  const last = at === binder.pages.length - 1
  const [text, setText] = useState(answer.text ?? "")
  useEffect(() => setText(answer.text ?? ""), [answer.text])
  const put = (next: Answer | undefined) => {
    if (open === NO_ANSWER_SHEET) return
    actions.perform(ANSWER, { book, page: page.id, answer: next }, { record: open.id })
  }
  const go = (to: number) => {
    const next = binder.pages[to]
    if (next) openPage.run(next.id)
  }
  return (
    <>
      <header className={styles.head}>
        <span className={styles.count}>
          {at + 1} / {binder.pages.length}
        </span>
        <span className={styles.title}>{page.title}</span>
      </header>
      <p className={styles.text}>{questionOf(page)}</p>
      {choices && (
        <ul className={styles.choices} aria-label={t(choices.pick === "one" ? "Pick one" : "Pick any")}>
          {choices.options.map(o => {
            const chosen = answer.chosen?.includes(o.id) === true
            return (
              <li key={o.id}>
                <button
                  type="button"
                  className={styles.choice}
                  aria-pressed={chosen}
                  disabled={open === NO_ANSWER_SHEET}
                  onClick={() => put(pressed(answer, o.id, choices.pick))}
                >
                  <span className={styles.mark} data-pick={choices.pick} aria-hidden="true" />
                  <span className={styles.label}>
                    {o.label}
                    {o.recommended && <span className={styles.recommended}>★ {t("Recommended")}</span>}
                  </span>
                  {o.description && <span className={styles.description}>{o.description}</span>}
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {scrap && (
        <div className={styles.scrap}>
          <ScrapView scrap={scrap.props as Parameters<typeof ScrapView>[0]["scrap"]} />
        </div>
      )}
      <textarea
        className={styles.write}
        aria-label={t("Other answer or note")}
        placeholder={t("Other answer or note")}
        value={text}
        readOnly={open === NO_ANSWER_SHEET}
        onChange={e => setText(e.target.value)}
        onBlur={() => {
          if (text !== (answer.text ?? "")) put(written(answer, text))
        }}
      />
      {open !== NO_ANSWER_SHEET && (
        <footer className={styles.buttons}>
          <ActionButton
            danger
            onClick={() => actions.perform(SETTLE, { book, outcome: "cancelled" }, { record: open.id })}
          >
            {t("Cancel")}
          </ActionButton>
          <span className={styles.gap} />
          {at > 0 && <ActionButton onClick={() => go(at - 1)}>{t("Back")}</ActionButton>}
          <ActionButton primary onClick={() => (last ? review() : go(at + 1))}>
            {t("Next")}
          </ActionButton>
        </footer>
      )}
    </>
  )
}

// 送る前の確かめ: 問いごとに 1 行（押すとその問いに戻る）。答えていない問いは薄く出し、そのまま送れる
function Review({
  book,
  binder,
  sheet,
  back,
}: {
  book: string
  binder: BinderEntry
  sheet: AnswerSheet
  back: () => void
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const openPage = useCommand(PAGE_OPEN)
  const settle = (outcome: "submitted" | "cancelled") =>
    actions.perform(SETTLE, { book, outcome }, { record: sheet.id })
  const canSettle = useAllowedOn(SETTLE, { book, outcome: "submitted" }, { record: sheet.id }).ok
  return (
    <>
      <header className={styles.head}>
        <span className={styles.title}>{t("Check your answers")}</span>
      </header>
      <ul className={styles.review}>
        {binder.pages.map(p => {
          const answer = answerIn(sheet.answers[p.id])
          const labels = (choicesOf(p)?.options ?? []).filter(o => answer.chosen?.includes(o.id)).map(o => o.label)
          const none = labels.length === 0 && !answer.text
          return (
            <li key={p.id}>
              <button
                type="button"
                className={styles.row}
                data-unanswered={none || undefined}
                onClick={() => {
                  back()
                  openPage.run(p.id)
                }}
              >
                <span className={styles.rowTitle}>{p.title}</span>
                <span className={styles.rowAnswer}>
                  {none
                    ? t("Not answered")
                    : answer.text && labels.length > 0
                      ? t("{chosen} “{text}”", { chosen: labels.join(t(", ")), text: answer.text })
                      : answer.text
                        ? t("“{text}”", { text: answer.text })
                        : labels.join(t(", "))}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      <footer className={styles.buttons}>
        <ActionButton danger disabled={!canSettle} onClick={() => settle("cancelled")}>
          {t("Cancel")}
        </ActionButton>
        <span className={styles.gap} />
        <ActionButton onClick={back}>{t("Back")}</ActionButton>
        <ActionButton primary disabled={!canSettle} onClick={() => settle("submitted")}>
          {t("Submit")}
        </ActionButton>
      </footer>
    </>
  )
}
