// 問うた 1 回の問いと答えの並び: クエスチョンのページ（控えなら写し）を 1 枚ずつ、番号と、そのタイプのプレゼンテーションのビューの定義の answerView で縮めて描く
// （書いていないタイプのページは名前だけ）。チケットスクリーンの右の枠と、控えのダイアログが使う
import type { ComponentType } from "react"
import { pageType } from "../../../core/core-catalog"
import { versionsDiffer } from "../../../core/page-versions"
import type { ItemPage } from "../../../core/placed"
import { useMessages } from "../../../ui/i18n"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { useCoreCatalog, useUiCatalog } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { useAnchorsScroll } from "../stand/anchor-context"
import { EmojiText } from "../text/EmojiText"
import styles from "./AskedAnswers.module.css"
import { NO_ANSWER } from "./index"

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

// クエスチョンのページ 1 枚と答え（そのタイプの answerView が無ければページの名前だけ）。
// 今の定義と版の違う写し（アンサー控えの、移し替えられなかった写し）は、ビューに渡さず、名前と読めない旨だけ
function PageAnswer({ page, answer }: { page: ItemPage; answer: unknown }) {
  const catalog = useCoreCatalog()
  const ui = useUiCatalog()
  const t = useMessages(kit)
  if (versionsDiffer(catalog, page as unknown as Readonly<Record<string, unknown>>))
    return (
      <span className={styles.answerTitle}>
        <EmojiText text={page.title} /> <span className={styles.unreadable}>{t("This page cannot be read")}</span>
      </span>
    )
  const presentation = pageType(catalog, page.type).presentation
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
