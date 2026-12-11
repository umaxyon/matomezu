// クエスチョンのビュー（プレゼンテーション question）: ステージに紙を置かず、クエスチョンのページを上から順に、何問目かと名前・質問文（マークダウン）・説明のページを開くリンク（ページのタイプのアイコンと題の札）・スニペット（写させる文と［コピー］）・選択肢（推しには ★）・図（スクラップボックス）・補足を書くテキストForm・ボタンで描く。
// 答えは、このクエスチョンの一番あとに開いたアンサーシート（base）に貯める。選択肢は押すたびに、補足のテキストFormは離れたときに、添えた画像は足す・外すたびに answer-sheet-answer で書く。
// 最後の問いで［次へ］を押すと、問いごとの答えを 1 行ずつ並べた確かめの画面にし、［サブミット］で送る（answer-sheet-settle）。［答えずに閉じる］はこのクエスチョン全部をやめる。
// まだ問われていなければ、問いを読むだけで見せる。決着したら（キャンセルした・取り下げた）、問いは出さず、真ん中に様子だけを出す
// （サブミットすると、クエスチョンは同じ書き込みで消える。答えはアンサー控えの写しから、チケットスクリーンか控えのダイアログで見る）。
// 中身は読む幅の列（最大の幅で真ん中に寄せる）に描く。ビューが広ければ列の左に問いの並び、狭ければ上に進み具合の線を出す（CSS のコンテナクエリ）。
// 問うた AI の鳥と作業の名前（チケットなら M-0324。QuestionAsker）は、広ければ問いの並びの上、狭ければ問いの上の行の左に出す。
// 問いの上の行には、作業の名前のあとにチケットの題も続ける（広いときは、鳥は問いの並びの上にあるので、この行には出さない）。
// 右クリックで、メニュー（question-context。画面の分割・スクリーンを閉じるなど）を開く（書く所のほか）

import { type MouseEvent, useRef, useState } from "react"
import type { ActionId, CommandId } from "../../../../plugin-api"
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
  useUiCatalog,
  useUnfinishedText,
} from "../../../../plugin-api/ui"
import {
  ANSWER_SHEET,
  type AnswerSheet,
  consultStage,
  latestSheet,
  NO_ANSWER_SHEET,
  NO_CONSULT,
  type Scrap,
  sheetTakesAnswers,
} from "../../../base"
import {
  ActionButton,
  ConsultThread,
  EmojiText,
  ImageTextArea,
  OneLineText,
  pageTypeIconOf,
  useAnchorRef,
  useBookOpenChoice,
  useStartTour,
  useSubmitAnswers,
} from "../../../base/ui"
import { imageRemoved, imagesAdded, pressed, withoutGone, written } from "../answering"
import { kit } from "../kit"
import {
  ANSWER_IMAGES_MAX,
  type Answer,
  answerIn,
  calloutsOf,
  choicesOf,
  detailOf,
  QUESTION_CONTEXT,
  questionOf,
  scrapBoxIdOf,
  scrapOf,
  snippetsOf,
  tourOf,
} from "../question"
import { answered, pickAgain } from "./answered"
import { CalloutsView } from "./CalloutsView"
import { FittedScrap } from "./FittedScrap"
import { AskerFace, QuestionAsker } from "./QuestionAsker"
import { QuestionText } from "./QuestionText"
import styles from "./QuestionView.module.css"
import { Snippets } from "./Snippets"

// ページを開くコマンドと、アンサーシートに答えを書く・決着させるアクション（base）
const PAGE_OPEN = "@matomezu/base:page-open" satisfies CommandId
const ANSWER = "@matomezu/base:answer-sheet-answer" satisfies ActionId
const SETTLE = "@matomezu/base:answer-sheet-settle" satisfies ActionId
const CONSULT_STOP = "@matomezu/base:answer-sheet-consult-stop" satisfies ActionId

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
  // 一番あとに開いたシート（サブミットしたシートはクエスチョンと一緒に消えるので、ここには無い）
  const sheet = latestSheet(sheets)
  const [reviewing, setReviewing] = useState(false)
  const open = sheet !== NO_ANSWER_SHEET && sheet.state === "answering" ? sheet : NO_ANSWER_SHEET
  const openMenu = useContextMenu(QUESTION_CONTEXT)
  // 書く所の右クリックは、文字の右クリックのまま
  const menu = (e: MouseEvent) => {
    if (e.target instanceof HTMLTextAreaElement) return
    openMenu(e, {})
  }
  const settled = sheet !== NO_ANSWER_SHEET && sheet.state !== "answering"
  const checking = reviewing && open !== NO_ANSWER_SHEET
  // 問うたワークルーム（一番あとに開いたシートの。まだ問われていなければ無い）
  const asker = sheet === NO_ANSWER_SHEET ? undefined : sheet.workroom
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div className={styles.question} onContextMenu={menu}>
      {settled ? (
        <Settled sheet={sheet} />
      ) : (
        <div className={styles.column}>
          <Outline
            book={book}
            asker={asker}
            binder={binder}
            page={page}
            sheet={open}
            checking={checking}
            review={open === NO_ANSWER_SHEET ? undefined : () => setReviewing(true)}
          />
          {checking ? (
            <Review book={book} binder={binder} sheet={open} back={() => setReviewing(false)} />
          ) : (
            <Asked
              book={book}
              asker={asker}
              binder={binder}
              page={page}
              sheet={open}
              review={() => setReviewing(true)}
            />
          )}
        </div>
      )}
    </div>
  )
}

// 決着した（キャンセルした・取り下げた）シートの様子（真ん中に）
function Settled({ sheet }: { sheet: AnswerSheet }) {
  const t = useMessages(kit)
  return (
    <div className={styles.settled} data-state={sheet.state}>
      <div className={styles.settledBody}>
        <span className={styles.settledMark} aria-hidden="true">
          –
        </span>
        <p className={styles.settledText}>
          {sheet.state === "cancelled" ? t("Closed without answering") : t("Withdrawn by the AI")}
        </p>
      </div>
    </div>
  )
}

// 問いの並び（広いビューで列の左。上に、問うた AI の鳥と作業の名前）と進み具合の線（狭いビューで上）。答えた問いには ✓。押すとその問いへ。答えている間は、最後に「確かめる」
function Outline({
  book,
  asker,
  binder,
  page,
  sheet,
  checking,
  review,
}: {
  book: string
  asker: string | undefined // 問うたワークルームの id
  binder: BinderEntry
  page: ItemPage
  sheet: AnswerSheet | typeof NO_ANSWER_SHEET
  checking: boolean
  review: (() => void) | undefined
}) {
  const t = useMessages(kit)
  const openPage = useCommand(PAGE_OPEN)
  const done = (p: ItemPage) =>
    sheet !== NO_ANSWER_SHEET && answered(sheet.answers[p.id]) && !pickAgain(p, sheet.answers[p.id])
  return (
    <>
      <nav className={styles.outline} aria-label={t("Questions")}>
        <div className={styles.outlineInner}>
          <QuestionAsker book={book} workroom={asker} className={styles.outlineAsker} />
          <ol className={styles.outlineList}>
            {binder.pages.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.outlineRow}
                  aria-current={!checking && p.id === page.id ? "step" : undefined}
                  data-done={done(p) || undefined}
                  onClick={() => openPage.run(p.id)}
                >
                  <span className={styles.outlineMark} aria-hidden="true">
                    {done(p) ? "✓" : i + 1}
                  </span>
                  <OneLineText className={styles.outlineTitle} text={p.title} />
                </button>
              </li>
            ))}
          </ol>
          {review && (
            <button
              type="button"
              className={styles.outlineCheck}
              aria-current={checking ? "step" : undefined}
              onClick={review}
            >
              {t("Check")} →
            </button>
          )}
        </div>
      </nav>
      <div className={styles.steps} aria-hidden="true">
        {binder.pages.map(p => (
          <i key={p.id} data-now={(!checking && p.id === page.id) || undefined} data-done={done(p) || undefined} />
        ))}
      </div>
    </>
  )
}

// 1 つの問い（狭いビューでは、上に問うた AI の鳥と作業の名前）
function Asked({
  book,
  asker,
  binder,
  page,
  sheet,
  review,
}: {
  book: string
  asker: string | undefined // 問うたワークルームの id
  binder: BinderEntry
  page: ItemPage
  sheet: AnswerSheet | typeof NO_ANSWER_SHEET // 答えているシート（無ければ、まだ問われていない）
  review: () => void
}) {
  const t = useMessages(kit)
  const actions = useActions()
  const openPage = useCommand(PAGE_OPEN)
  const answering = sheet
  // 答えを書けるか（行えなければ、押す・書くを始めない）
  const allowed = useAllowedOn(
    ANSWER,
    { book, page: page.id },
    answering === NO_ANSWER_SHEET ? undefined : { record: answering.id },
  ).ok
  // 問うた AI に相談している間は答えられないが、問いを見て回る・答えずに閉じるはできる
  const asking = sheet !== NO_ANSWER_SHEET && consultStage(sheet) !== NO_CONSULT
  const open = allowed && answering !== NO_ANSWER_SHEET && sheetTakesAnswers(answering) ? answering : NO_ANSWER_SHEET
  const choices = choicesOf(page)
  // 問うた AI が選択肢を直して、選んでいた物が無くなれば外して書く（選び直すよう出す）
  const saved = answerIn(sheet === NO_ANSWER_SHEET ? undefined : sheet.answers[page.id])
  const answer = withoutGone(saved, choices?.options)
  const gone = answer !== saved
  const anchor = useAnchorRef()
  const figure = scrapBoxIdOf(page)
  const scrap = scrapOf(page)
  const detail = detailOf(page)
  const at = binder.pages.findIndex(p => p.id === page.id)
  const last = at === binder.pages.length - 1
  // 書いた文は書きかけ置き場にも預ける（読み直しても戻る。戻った文は、焦点を外すか次へ進むと答えに入る）
  const [text, setText, settleText] = useUnfinishedText(
    kit,
    {
      on: sheet === NO_ANSWER_SHEET ? { page: page.id } : { record: { kind: ANSWER_SHEET.id, id: sheet.id } },
      form: page.id,
    },
    answer.text ?? "",
  )
  const put = (next: Answer | undefined) => {
    if (open === NO_ANSWER_SHEET) return
    if (actions.perform(ANSWER, { book, page: page.id, answer: next }, { record: open.id }).ok) settleText()
  }
  // 答えに入れていない文があれば入れた答え（入れていなければ、答えのまま）
  const unsaved = text !== (answer.text ?? "")
  const withText = unsaved ? (written(answer, text) ?? {}) : answer
  const keepText = () => {
    if (unsaved) put(written(answer, text))
  }
  // 画像は足した・外した時にすぐ書く（書きかけの文も一緒に入れる）。足すのは置き場に置き終えてからなので、その時の答えを読む
  const latest = useRef(withText)
  latest.current = withText
  const images = answer.images ?? []
  const go = (to: number) => {
    keepText()
    const next = binder.pages[to]
    if (next) openPage.run(next.id)
  }
  return (
    <>
      <div className={styles.main}>
        {sheet === NO_ANSWER_SHEET && <p className={styles.state}>{t("Not asked yet")}</p>}
        <header className={styles.head}>
          <QuestionAsker book={book} workroom={asker} named className={styles.headAsker} />
          <span className={styles.count}>
            {at + 1} / {binder.pages.length}
          </span>
        </header>
        <h2 className={styles.title}>
          <EmojiText text={page.title} />
        </h2>
        {asking && <ConsultingBand sheet={sheet} />}
        {sheet !== NO_ANSWER_SHEET && <PageConsults sheet={sheet} page={page.id} />}
        <QuestionText className={styles.text} text={questionOf(page)} of={page.id} field="question" />
        {detail !== undefined && <Detail book={book} page={detail} />}
        <TourButton page={page} />
        {scrap && (
          <div ref={figure === undefined ? undefined : anchor(figure)}>
            <Figure book={book} scrap={scrap} />
          </div>
        )}
        <CalloutsView callouts={calloutsOf(page)} of={page.id} />
        <Snippets snippets={snippetsOf(page)} />
        {gone && <p className={styles.gone}>{t("⚠ A choice you picked is gone. Pick again")}</p>}
        {choices && (
          <ul className={styles.choices} aria-label={t(choices.pick === "one" ? "Pick one" : "Pick any")}>
            {choices.options.map(o => {
              const chosen = answer.chosen?.includes(o.id) === true
              return (
                <li key={o.id} ref={anchor(o.id)}>
                  <button
                    type="button"
                    className={styles.choice}
                    aria-pressed={chosen}
                    disabled={open === NO_ANSWER_SHEET}
                    onClick={() => put(pressed(withText, o.id, choices.pick))}
                  >
                    <span className={styles.mark} data-pick={choices.pick} aria-hidden="true" />
                    <span className={styles.label}>
                      <EmojiText text={o.label} />
                      {o.recommended && <span className={styles.badge}>★ {t("Recommended")}</span>}
                    </span>
                    {o.description && (
                      <span className={styles.description}>
                        <EmojiText text={o.description} />
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        <ImageTextArea
          className={styles.write}
          aria-label={t("Other answer or note")}
          placeholder={t("Other answer, note or clipboard image")}
          value={text}
          readOnly={open === NO_ANSWER_SHEET}
          onChange={e => setText(e.target.value)}
          onBlur={keepText}
          images={images}
          max={ANSWER_IMAGES_MAX}
          onAdded={added => put(imagesAdded(latest.current, added))}
          onRemove={id => put(imageRemoved(withText, id))}
        />
        {open !== NO_ANSWER_SHEET && <p className={styles.hint}>{t("Answers are kept as you go")}</p>}
      </div>
      {sheet !== NO_ANSWER_SHEET && (open !== NO_ANSWER_SHEET || asking) && (
        <footer className={styles.buttons}>
          <ActionButton danger onClick={() => actions.perform(SETTLE, { sheet: sheet.id, book, outcome: "cancelled" })}>
            {t("Close without answering")}
          </ActionButton>
          <span className={styles.gap} />
          {at > 0 && <ActionButton onClick={() => go(at - 1)}>{t("Back")}</ActionButton>}
          <ActionButton
            primary
            onClick={() => {
              if (!last) return go(at + 1)
              keepText()
              review()
            }}
          >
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
  const submit = useSubmitAnswers()
  // 問うた AI に相談している間と、選び直す問いがある間は、サブミットできない（答えずに閉じるはできる）
  const again = binder.pages.some(p => pickAgain(p, sheet.answers[p.id]))
  const canSubmit =
    useAllowedOn(SETTLE, { sheet: sheet.id, book, outcome: "submitted" }).ok && sheetTakesAnswers(sheet) && !again
  const canCancel = useAllowedOn(SETTLE, { sheet: sheet.id, book, outcome: "cancelled" }).ok
  return (
    <>
      <div className={styles.main}>
        {consultStage(sheet) !== NO_CONSULT && <ConsultingBand sheet={sheet} />}
        <h2 className={styles.title}>{t("Check your answers")}</h2>
        <p className={styles.hint}>{t("Press a row to go back to its question")}</p>
        <ul className={styles.review}>
          {binder.pages.map(p => {
            const answer = answerIn(sheet.answers[p.id])
            const labels = (choicesOf(p)?.options ?? []).filter(o => answer.chosen?.includes(o.id)).map(o => o.label)
            const none = !answered(answer)
            const gone = pickAgain(p, answer)
            const count = answer.images?.length ?? 0
            const said =
              answer.text && labels.length > 0
                ? t("{chosen} “{text}”", { chosen: labels.join(t(", ")), text: answer.text })
                : answer.text
                  ? t("“{text}”", { text: answer.text })
                  : labels.join(t(", "))
            const images = count > 0 ? t("Images: {count}", { count }) : ""
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={styles.row}
                  data-unanswered={none || undefined}
                  data-pick-again={gone || undefined}
                  onClick={() => {
                    back()
                    openPage.run(p.id)
                  }}
                >
                  <span className={styles.rowMark} aria-hidden="true">
                    {none || gone ? "" : "✓"}
                  </span>
                  <span className={styles.rowTitle}>{p.title}</span>
                  <span className={styles.rowEdit}>{none ? t("Answer") : t("Edit")}</span>
                  <span className={styles.rowAnswer}>
                    {gone ? t("⚠ Pick again") : none ? t("Not answered") : [said, images].filter(Boolean).join(t(", "))}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
      <footer className={styles.buttons}>
        <ActionButton
          danger
          disabled={!canCancel}
          onClick={() => actions.perform(SETTLE, { sheet: sheet.id, book, outcome: "cancelled" })}
        >
          {t("Close without answering")}
        </ActionButton>
        <span className={styles.gap} />
        <ActionButton onClick={back}>{t("Back")}</ActionButton>
        <ActionButton
          primary
          disabled={!canSubmit}
          onClick={() =>
            submit(
              sheet.id,
              book,
              binder.pages.map(p => p.id),
            )
          }
        >
          {t("Submit")}
        </ActionButton>
      </footer>
    </>
  )
}

// 問うた AI に相談している間の帯: 答えられないことを段ごとの文で出し（AI が読む前・読んだ後・コンソールで話している）、利用者が外すボタンを添える
// （答えを待つ間は「頼むのをやめる」、コンソールで話している間は「答えに戻る」。押すと、すぐ答えられる形に戻る）
const STAGE_TEXT = {
  asked: "🐦 You asked the AI. You can answer when it answers",
  seen: "🐦 The AI read it. You can answer when it answers",
  talking: "🐦 You are talking with the AI in the console. You can answer when you are done",
} as const

function ConsultingBand({ sheet }: { sheet: AnswerSheet }) {
  const t = useMessages(kit)
  const actions = useActions()
  const canStop = useAllowedOn(CONSULT_STOP, {}, { record: sheet.id }).ok
  const stage = consultStage(sheet)
  if (stage === NO_CONSULT) return null
  return (
    <p className={styles.consulting} role="status">
      <span className={styles.consultingText}>{t(STAGE_TEXT[stage])}</span>
      <button
        type="button"
        className={styles.consultingStop}
        disabled={!canStop}
        onClick={() => actions.perform(CONSULT_STOP, {}, { record: sheet.id })}
      >
        {t(stage === "talking" ? "Back to answering" : "Stop asking")}
      </button>
    </p>
  )
}

// クエスチョンのページ page への相談と、問うた AI の答えの並び（利用者がやめた相談も残す）
function PageConsults({ sheet, page }: { sheet: AnswerSheet; page: string }) {
  const t = useMessages(kit)
  const consults = (sheet.consults ?? [])
    .filter(c => c.page === page)
    .map(c => ({ text: c.text, ...(c.images ? { images: c.images } : {}), replies: c.replies ?? [] }))
  return (
    <ConsultThread
      consults={consults}
      face={<AskerFace workroom={sheet.workroom} />}
      pointed={t("(Pointed at this question)")}
    />
  )
}

// 問いの図と、その元のページ（同じブック book の、図を取ったページ）。元のページを押すと「開く／分割で開く」を選ぶ。元のページが無くなっていれば、押せない
function Figure({ book, scrap }: { book: string; scrap: Scrap }) {
  const t = useMessages(kit)
  const { found, choice } = useOpenablePage(book, scrap.page)
  return (
    <figure className={styles.figure}>
      <FittedScrap scrap={scrap} className={styles.scrap} />
      <figcaption className={styles.source}>
        {found === NO_PAGE ? (
          <OneLineText className={styles.sourceFrom} text={t("The original page is gone")} />
        ) : (
          <>
            <OneLineText className={styles.sourceFrom} text={t("From “{page}”", { page: found.title })} />
            <button type="button" className={styles.sourceLink} onClick={choice.onClick}>
              {t("Open the original page")} →
            </button>
            {choice.bubble}
          </>
        )}
      </figcaption>
    </figure>
  )
}

// 見ているブックのページ page（無ければ NO_PAGE）と、それを開く選び方（図の元のページと説明のページ）
function useOpenablePage(
  book: string,
  page: string,
): {
  found: ItemPage | typeof NO_PAGE
  choice: ReturnType<typeof useBookOpenChoice>
} {
  const shown = useShownBook()
  const at = shown === NO_BOOK ? NO_PAGE : findPage(shown, page)
  const choice = useBookOpenChoice({ book, page })
  return { found: at === NO_PAGE ? NO_PAGE : at.page, choice }
}

// 問いのツアーを始めるボタン（ツアーが無ければ出さない）。ツアーの終わりは、どこにも返さない
function TourButton({ page }: { page: ItemPage }) {
  const t = useMessages(kit)
  const start = useStartTour()
  const spots = tourOf(page)
  if (spots.length === 0) return null
  return (
    <button type="button" className={styles.detail} onClick={() => start(`${kit.name("question")}:${page.id}`, spots)}>
      <span className={styles.detailIcon}>
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        >
          <path d="M6 21V4" strokeLinecap="round" />
          <path d="M6 4h11l-2.5 4L17 12H6" />
        </svg>
      </span>
      <span className={styles.detailText}>
        <span className={styles.detailTitle}>{t("Take the tour")}</span>
        <span className={styles.detailLead}>{t("{count} spots", { count: spots.length })}</span>
      </span>
      <span className={styles.detailArrow} aria-hidden="true">
        →
      </span>
    </button>
  )
}

// 説明のページを開くリンク: ページのタイプのアイコンと題を札にして出す（押すと開く）。そのページが無ければ、無いと出す
function Detail({ book, page }: { book: string; page: string }) {
  const t = useMessages(kit)
  const ui = useUiCatalog()
  const { found, choice } = useOpenablePage(book, page)
  if (found === NO_PAGE) return <p className={styles.detailGone}>{t("The explanation page is gone")}</p>
  return (
    <>
      <button type="button" className={styles.detail} onClick={choice.onClick}>
        <span className={styles.detailIcon}>{pageTypeIconOf(ui, found.type)}</span>
        <span className={styles.detailText}>
          <span className={styles.detailLead}>{t("More in")}</span>
          <OneLineText className={styles.detailTitle} text={found.title} />
        </span>
        <span className={styles.detailArrow} aria-hidden="true">
          →
        </span>
      </button>
      {choice.bubble}
    </>
  )
}
