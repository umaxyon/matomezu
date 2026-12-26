// クエスチョンのビュー（プレゼンテーション question）: ステージに紙を置かず、クエスチョンのページを上から順に、何問目かと名前・質問文（マークダウン）・説明のページを開くリンク（ページのタイプのアイコンと題の札）・スニペット（写させる文と［コピー］）・選択肢（推しには ★）・図（スクラップボックス）・補足を書くテキストForm・ボタンで描く。
// 答えは、このクエスチョンの一番あとに開いたアンサーシート（base）に貯める。選択肢は押すたびに、補足のテキストFormは離れたときに、添えた画像は足す・外すたびに answer-sheet-answer で書く。
// 最後の問いで［次へ］を押すと、問いごとの答えを 1 行ずつ並べた確かめの画面にし、［サブミット］で送る（answer-sheet-settle）。［答えずに閉じる］はこのクエスチョン全部をやめる。
// まだ問われていなければ、問いを読むだけで見せる。決着したら（キャンセルした・取り下げた）、問いは出さず、真ん中に様子だけを出す
// （サブミットすると、クエスチョンは同じ書き込みで消える。答えはアンサー控えの写しから、チケットスクリーンか控えのダイアログで見る）。
// 中身は読む幅の列（最大の幅で真ん中に寄せる）に描く。ビューが広ければ列の左に問いの並び、狭ければ上に進み具合の線を出す（CSS のコンテナクエリ）。
// 問うた AI の鳥と作業の名前（QuestionAsker）は、広ければ問いの並びの上、狭ければ問いの上の行の左に出す。
// 問いの上の行には、作業の名前のあとにチケットの題も続ける（広いときは、鳥は問いの並びの上にあるので、この行には出さない）。
// 同じ作業で前にサブミットした物があれば「前回の回答」のリンク（PreviousAnswer）を、広ければ問いの並びの下、狭ければ問いの上の行の右に出す。
// 右クリックで、メニュー（question-context。画面の分割・スクリーンを閉じるなど）を開く（書く所のほか）
import { type MouseEvent, useState } from "react"
import { findPage, type ItemPage, NO_BINDER, NO_BOOK, NO_PAGE, pagesIn } from "../../../../plugin-api"
import {
  useCommand,
  useContextMenu,
  useMessages,
  useRecords,
  useShownBook,
  useShownPage,
} from "../../../../plugin-api/ui"
import { ANSWER_SHEET, type AnswerSheet, latestSheet, NO_ANSWER_SHEET } from "../../../base"
import { OneLineText, useAnchorsScroll } from "../../../base/ui"
import { kit } from "../kit"
import { QUESTION_CONTEXT } from "../question"
import { Asked, type QuestionBinder } from "./Asked"
import { answered, pickAgain } from "./answered"
import { PAGE_OPEN } from "./ids"
import { PreviousAnswer } from "./PreviousAnswer"
import { QuestionAsker } from "./QuestionAsker"
import styles from "./QuestionView.module.css"
import { Review } from "./Review"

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

function Question({ book, binder, page }: { book: string; binder: QuestionBinder; page: ItemPage }) {
  const sheets = useRecords(ANSWER_SHEET.id, { where: [{ key: "binder", eq: binder.id }] })
  // 一番あとに開いたシート（サブミットしたシートはクエスチョンと一緒に消えるので、ここには無い）
  const sheet = latestSheet(sheets)
  const [reviewing, setReviewing] = useState(false)
  const open = sheet !== NO_ANSWER_SHEET && sheet.state === "answering" ? sheet : NO_ANSWER_SHEET
  const openMenu = useContextMenu(QUESTION_CONTEXT)
  const scroll = useAnchorsScroll() // 中の物の伝言や印を、スクロールで見えている所だけに出す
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
    <div ref={scroll} className={styles.question} onContextMenu={menu}>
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
            back={() => setReviewing(false)}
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

// 問いの並び（広いビューで列の左。上に、問うた AI の鳥と作業の名前）と進み具合の線（狭いビューで上）。答えた問いには ✓。押すとその問いへ。答えている間は、最後に「確かめる」。その下に間を空けて「前回の回答」
function Outline({
  book,
  asker,
  binder,
  page,
  sheet,
  checking,
  review,
  back,
}: {
  book: string
  asker: string | undefined // 問うたワークルームの id
  binder: QuestionBinder
  page: ItemPage
  sheet: AnswerSheet | typeof NO_ANSWER_SHEET
  checking: boolean
  review: (() => void) | undefined
  back: () => void // 確かめの画面から問いの画面へ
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
                  onClick={() => {
                    // 今のページの問いを押したときはページが替わらないので、確かめの画面はここで閉じる
                    back()
                    openPage.run(p.id)
                  }}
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
          <PreviousAnswer book={book} className={styles.outlinePrevious} />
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
