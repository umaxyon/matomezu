// ex8 の見た目を結ぶ: カードのプレゼンテーションのビュー（開いたページのカードを並べ、自分でスクロールする。並べ替えるボタンと、押したカードを選ぶ。
// 右クリックで、ページのメニューを名乗った自分のメニューを開く）と、印刷区画 1 つのビュー（ページのカードを紙に並べる）
import { NO_PAGE, NO_STATE } from "matomezu"
import {
  definePluginUi,
  type PrintSheetProps,
  useContextMenu,
  useMessages,
  usePage,
  usePluginState,
  useSetPluginState,
} from "matomezu/ui"
import { EX8 } from "."
import { CARDS, DECK_ORDER, DECK_PICKED } from "./deck"
import { kit } from "./kit"
import styles from "./views.module.css"

// 単語帳の右クリックのメニュー: ページのメニューを名乗り、土台の共通の行（画面を分割・設定… など）を並べてもらう
const DECK_CONTEXT = kit.name("deck-context")

// ページのフィールド cards（ページの型にはタイプのフィールドが無いので、在るかを確かめて読む）
const cardsOf = (page: object | typeof NO_PAGE): readonly string[] =>
  page !== NO_PAGE && "cards" in page && Array.isArray(page.cards) ? page.cards : []

function Cards({
  cards,
  picked = "none",
  onPick,
}: {
  cards: readonly string[]
  picked?: number | "none"
  onPick?: (i: number) => void
}) {
  return (
    <ul className={styles.cards}>
      {cards.map((word, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 同じ言葉のカードもあり、並びの位置で区別する
        <li key={i} className={styles.card} data-ex8-card data-picked={picked === i} onPointerDown={() => onPick?.(i)}>
          {word}
        </li>
      ))}
    </ul>
  )
}

function CardsView() {
  const t = useMessages(kit)
  const written = cardsOf(usePage())
  const order = usePluginState(kit, DECK_ORDER)
  const setOrder = useSetPluginState(kit, DECK_ORDER)
  const pickedState = usePluginState(kit, DECK_PICKED)
  const picked = pickedState === NO_STATE ? "none" : pickedState
  const setPicked = useSetPluginState(kit, DECK_PICKED)
  const cards = order === "sorted" ? [...written].sort() : written
  const openMenu = useContextMenu(DECK_CONTEXT)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: 右クリックのメニューはポインタの操作で、キーの操作はメニューとコマンドが受ける
    <div className={styles.deck} data-ex8-deck onContextMenu={e => openMenu(e, {})}>
      <button
        type="button"
        aria-pressed={order === "sorted"}
        onClick={() => setOrder(order === "sorted" ? "written" : "sorted")}
      >
        {t("sort cards")}
      </button>
      {cards.length > 0 ? (
        <Cards cards={cards} picked={picked} onPick={i => setPicked(i)} />
      ) : (
        <p className={styles.empty}>{t("no cards")}</p>
      )}
    </div>
  )
}

// 可変ページでないので、ページ 1 つが印刷区画 1 つ（column・row は 0）
function CardsSheet({ page }: PrintSheetProps) {
  return <Cards cards={cardsOf(page)} />
}

export const EX8_UI = definePluginUi(EX8, {
  presentationViews: { [CARDS.id]: { view: CardsView, printSheet: CardsSheet, contextMenus: [DECK_CONTEXT] } },
  contextMenus: [{ id: DECK_CONTEXT, title: kit.message("Right-click: deck"), kind: "page" }],
})

export default EX8_UI

declare module "matomezu/catalog" {
  interface ContextMenuTable {
    "ex8:deck-context": Record<string, never> // 単語帳の上（何も受け取らない）
  }
}
