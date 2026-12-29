// 問うた 1 回の問いと答えの並び: クエスチョンのページ（控えなら写し）を 1 枚ずつ、番号と、そのタイプのプレゼンテーションのビューの定義の answerView で縮めて描く
// （書いていないタイプのページは名前だけ）。チケットスクリーンの右の枠と、控えのダイアログが使う
import type { ComponentType } from "react"
import { versionsDiffer } from "../../../core/page-versions"
import type { ItemPage } from "../../../core/placed"
import { NO_RECORD } from "../../../core/records"
import { useMessages } from "../../../ui/i18n"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { RECORD_WAITING, useRecord, useWholeRecord } from "../../../ui/record-hooks"
import { useCoreCatalog, useUiCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useAnchorsScroll } from "../stand/anchor-context"
import { EmojiText } from "../text/EmojiText"
import { LoadingArea } from "../utils/LoadingArea"
import styles from "./AskedAnswers.module.css"
import { NO_ANSWER } from "./question"
import { ANSWER_RECEIPT, receiptPages } from "./receipt"

declare module "../../../core/catalog" {
  interface PresentationViewExtras {
    // クエスチョンのページ 1 枚と、そのページの答え（答えていなければ NO_ANSWER）を、読むだけに縮めて描くビュー。
    // 書いていないタイプのページは、名前だけを出す
    answerView?: ComponentType<{ page: ItemPage; answer: unknown }>
  }
}

// ページ pages と、ページの id → 答え answers
export function AskedAnswers({
  pages,
  answers,
}: {
  pages: readonly ItemPage[]
  answers: Readonly<Record<string, unknown>>
}) {
  const scroll = useAnchorsScroll(kit.name("asked-answers"))
  return (
    <ol ref={scroll} className={styles.answers}>
      {pages.map((page, i) => (
        <li key={page.id} className={styles.answerRow}>
          <span className={styles.answerCount}>{i + 1}</span>
          <PageAnswer page={page} answer={page.id in answers ? answers[page.id] : NO_ANSWER} />
        </li>
      ))}
    </ol>
  )
}

// アンサー控え receipt（id）の、写したページと答え。中身が届くまでは、灰色の面に読み込み中と出し、問いと答えが形に合わなければ、読めない旨を出す
export function ReceiptAnswers({ receipt }: { receipt: string }) {
  const t = useMessages(kit)
  const row = useRecord(ANSWER_RECEIPT.id, receipt)
  const whole = useWholeRecord(ANSWER_RECEIPT.id, receipt)
  if (row === NO_RECORD) return null
  if (whole === NO_RECORD)
    return <p className={styles.unreadableReceipt}>{t("The questions and answers cannot be read")}</p>
  if (whole === RECORD_WAITING) return <LoadingArea />
  return <AskedAnswers pages={receiptPages(whole)} answers={whole.answers} />
}

// クエスチョンのページ 1 枚と答え（そのタイプの answerView が無ければページの名前だけ）。
// 今の定義と版の違う写し（アンサー控えの、移し替えられなかった写し）と、機能台帳に無いタイプのページ（プラグインを外したなど）は、ビューに渡さず、名前と読めない旨だけ
function PageAnswer({ page, answer }: { page: ItemPage; answer: unknown }) {
  const catalog = useCoreCatalog()
  const ui = useUiCatalog()
  const t = useMessages(kit)
  const type = catalog.pageTypes.get(page.type)
  if (!type || versionsDiffer(catalog, page as unknown as Readonly<Record<string, unknown>>))
    return (
      <span className={styles.answerTitle}>
        <EmojiText text={page.title} /> <span className={styles.unreadable}>{t("This page cannot be read")}</span>
      </span>
    )
  const presentation = type.presentation
  const View = ui.presentationViews.get(presentation)?.answerView
  if (!View)
    return (
      <span className={styles.answerTitle}>
        <EmojiText text={page.title} />
      </span>
    )
  // 答えのビューが投げたら、その 1 枚にだけ止めた印を出す
  return (
    <PluginViewBoundary
      origin={{
        plugin: ui.presentationOwners.get(presentation) ?? presentation,
        kind: kit.name("answer-view"),
        id: presentation,
      }}
    >
      <View page={page} answer={answer} />
    </PluginViewBoundary>
  )
}
