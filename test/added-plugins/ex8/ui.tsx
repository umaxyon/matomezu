// Connects the look of ex8: the view of the card presentation (it lays out the cards of the opened page and scrolls by itself; it has a sort button and selects a card when pressed.
// A right-click opens its own menu that declares itself as the page menu), and the view of one print section (it lays out the cards of the page on paper)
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

// Right-click menu of the deck: it declares itself as the page menu and has the base's common rows (split screen, settings..., and so on) laid out
const DECK_CONTEXT = kit.name("deck-context")

// The page field `cards` (the page type has no field of the page type, so check that it exists before reading)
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
        // biome-ignore lint/suspicious/noArrayIndexKey: cards can have the same word, so they are told apart by position in the row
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
    // biome-ignore lint/a11y/noStaticElementInteractions: the right-click menu is a pointer operation; key operations are handled by the menu and commands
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

// Not a variable page, so one page is one print section (`column` and `row` are 0)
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
    "ex8:deck-context": Record<string, never> // on the deck (receives nothing)
  }
}
