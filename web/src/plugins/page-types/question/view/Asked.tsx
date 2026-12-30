// クエスチョンのビューの 1 つの問い（Asked）: 問い・図・吹き出し・抜き書き・選択肢・文と画像の答え、図の元のページと説明のページを開くリンク、問いのツアーを始めるボタン

import { findPage, type ItemPage, NO_BOOK, NO_PAGE } from "../../../../plugin-api"
import {
  useActions,
  useAllowedOn,
  useCommand,
  useMessages,
  usePluginState,
  useShownBook,
  useUiCatalog,
  useUnfinishedText,
  useUpdatePluginState,
} from "../../../../plugin-api/ui"
import {
  ANSWER_SHEET,
  type AnswerSheet,
  consultStage,
  NO_ANSWER_SHEET,
  NO_CONSULT,
  type Scrap,
  sheetTakesAnswers,
} from "../../../base"
import {
  ActionButton,
  CalloutsView,
  EmojiText,
  ImageTextArea,
  OneLineText,
  pageTypeIconOf,
  SnippetsView,
  useAnchorRef,
  useBookOpenChoice,
  useCanSend,
  useLandmarkRef,
  useLandmarkRefs,
  useReadAnswerSheet,
  useStartTour,
  useToastRefused,
  useWindowOnlyWrites,
} from "../../../base/ui"
import { imageRemoved, imagesAdded, pressed, withoutGone, written } from "../answering"
import { IMAGES_PUTTING, puttingAfter, puttingKey } from "../images-putting"
import { kit } from "../kit"
import { QUESTION_CHOICE_LANDMARK, QUESTION_NEXT_LANDMARK } from "../press-landmarks"
import {
  ANSWER_IMAGES_MAX,
  type Answer,
  answerIn,
  calloutsOf,
  choicesOf,
  detailOf,
  questionOf,
  scrapBoxIdOf,
  scrapOf,
  snippetsOf,
  tourOf,
} from "../question"
import { questionMarkdown } from "../question-text"
import { answered } from "./answered"
import { ConsultingBand, PageConsults, STAGE_TEXT } from "./Consulting"
import { FittedScrap } from "./FittedScrap"
import { ANSWER, PAGE_OPEN, SETTLE } from "./ids"
import { PreviousAnswer } from "./PreviousAnswer"
import { QuestionAsker } from "./QuestionAsker"
import { QuestionText } from "./QuestionText"
import styles from "./QuestionView.module.css"

// クエスチョン（バインダ）の id と、その中のページ（並びの順）
export interface QuestionBinder {
  id: string
  pages: readonly ItemPage[]
}

// 1 つの問い（狭いビューでは、上に問うた AI の鳥と作業の名前）
export function Asked({
  book,
  asker,
  binder,
  page,
  sheet,
  review,
}: {
  book: string
  asker: string | undefined // 問うたワークルームの id
  binder: QuestionBinder
  page: ItemPage
  sheet: AnswerSheet | typeof NO_ANSWER_SHEET // 答えているシート（無ければ、まだ問われていない）
  review: () => void
}) {
  const t = useMessages(kit)
  const canSend = useCanSend()
  const actions = useActions()
  const windowOnly = useWindowOnlyWrites()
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
  // 使い方のツアーが押させる所: 答えの無い間は選択肢、答えを入れたら［次へ］
  const choice = useLandmarkRefs(QUESTION_CHOICE_LANDMARK.id)
  const next = useLandmarkRef<HTMLButtonElement>(QUESTION_NEXT_LANDMARK.id)
  const isAnswered = answered(answer)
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
  const images = answer.images ?? []
  // 画像は、置き場に置き終えた時のシートの答えに足す（置く間にほかの問いへ移っていても、その間に書いた答えを消さない）。
  // 書きかけの文は入れず、書きかけ置き場に残す。シートが答えを受けなくなっていれば足さず、訳をトーストで知らせる
  const readSheet = useReadAnswerSheet()
  const toastRefused = useToastRefused()
  const tellNotAdded = (now: AnswerSheet | typeof NO_ANSWER_SHEET) => {
    // 答えずに閉じたのは利用者なので、知らせない
    if (now !== NO_ANSWER_SHEET && now.state === "cancelled") return
    const withdrawn = now !== NO_ANSWER_SHEET && now.state === "withdrawn"
    const stage = now === NO_ANSWER_SHEET || withdrawn ? NO_CONSULT : consultStage(now)
    const why = withdrawn
      ? kit.message("Withdrawn by the AI")
      : stage === NO_CONSULT
        ? kit.message("This question no longer takes answers")
        : STAGE_TEXT[stage]
    actions.showToast({
      kind: "warn",
      message: kit.message("The image was not added to the answer"),
      detail: { message: why },
    })
  }
  const addImages = (sheet: string, added: readonly string[]) => {
    const now = readSheet(sheet)
    if (now === NO_ANSWER_SHEET || !sheetTakesAnswers(now)) return tellNotAdded(now)
    const answer = imagesAdded(withoutGone(answerIn(now.answers[page.id]), choices?.options), added)
    toastRefused(actions.perform(ANSWER, { book, page: page.id, answer }, { record: sheet }))
  }
  const putting = usePluginState(kit, IMAGES_PUTTING)
  const updatePutting = useUpdatePluginState(kit, IMAGES_PUTTING)
  const imagesKey = sheet === NO_ANSWER_SHEET ? "" : puttingKey(sheet.id, page.id)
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
          <PreviousAnswer book={book} className={styles.headPrevious} />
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
        <CalloutsView
          callouts={calloutsOf(page).map(c => ({ ...c, text: questionMarkdown(c.text) }))}
          of={page.id}
          onSkin="colors"
        />
        <SnippetsView snippets={snippetsOf(page)} />
        {gone && <p className={styles.gone}>{t("⚠ A choice you picked is gone. Pick again")}</p>}
        {choices && (
          <ul className={styles.choices} aria-label={t(choices.pick === "one" ? "Pick one" : "Pick any")}>
            {choices.options.map(o => {
              const chosen = answer.chosen?.includes(o.id) === true
              return (
                <li key={o.id} ref={anchor(o.id)}>
                  <button
                    ref={isAnswered ? undefined : choice}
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
          onAdded={added => sheet !== NO_ANSWER_SHEET && addImages(sheet.id, added)}
          onBatch={(batch, running) => updatePutting(now => puttingAfter(now, imagesKey, batch, running))}
          batches={putting[imagesKey] ?? []}
          onFailedAway={why => actions.showToast({ kind: "warn", ...why })}
          onRemove={id => put(imageRemoved(withText, id))}
        />
        {open !== NO_ANSWER_SHEET && <p className={styles.hint}>{t("Answers are kept as you go")}</p>}
      </div>
      {sheet !== NO_ANSWER_SHEET && (open !== NO_ANSWER_SHEET || asking) && (
        <footer className={styles.buttons}>
          <ActionButton
            danger
            disabled={windowOnly || !canSend}
            onClick={() => actions.perform(SETTLE, { sheet: sheet.id, book, outcome: "cancelled" })}
          >
            {t("Close without answering")}
          </ActionButton>
          <div className={styles.onward}>
            {at > 0 && <ActionButton onClick={() => go(at - 1)}>{t("Back")}</ActionButton>}
            <ActionButton
              ref={isAnswered ? next : undefined}
              primary
              onClick={() => {
                if (!last) return go(at + 1)
                keepText()
                review()
              }}
            >
              {t("Next")}
            </ActionButton>
          </div>
        </footer>
      )}
    </>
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
