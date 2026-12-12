// Views of ex12: a screen arrangement that stacks screens vertically, a screen that shows a label, and the switch buttons
import {
  ScreenView,
  useActions,
  useArrangedScreens,
  useMessages,
  usePluginState,
  useScreen,
  useScreens,
  useSetPluginState,
} from "matomezu/ui"
import { EX12_ADDED, EX12_HEIGHT, EX12_PANEL, EX12_STACK } from "."
import { kit } from "./kit"

const ONE_SCREEN = "@matomezu/base:one-screen"
const BOOK_SCREEN = "@matomezu/base:book-screen"

// Stacks the open screens from the top, in the order they were opened. The height is a per-screen value; content that does not fit scrolls inside.
// This is a screen arrangement widget, so it can name the screens to stack by id (useArrangedScreens)
export function Ex12Stack() {
  const { screens } = useArrangedScreens()
  return (
    <div data-ex12-stack style={{ position: "absolute", inset: 0, overflow: "auto" }}>
      {screens.map(s => (
        <Ex12Row key={s.id} screen={s.id} current={s.current} closable={s.def === EX12_PANEL.id} />
      ))}
    </div>
  )
}

// One stacked screen: draws the screen inside a frame of the given height
function Ex12Row({ screen, current, closable }: { screen: string; current: boolean; closable: boolean }) {
  const t = useMessages(kit)
  const height = usePluginState(kit, EX12_HEIGHT, screen)
  const setHeight = useSetPluginState(kit, EX12_HEIGHT)
  const { close } = useArrangedScreens()
  return (
    <section data-ex12-row={screen} data-current={current} style={{ borderBottom: "1px solid gray" }}>
      <div>
        <button type="button" onClick={() => setHeight(screen, height + 100)}>
          {t("taller")}
        </button>
        {closable && (
          <button type="button" onClick={() => close(screen)}>
            {t("close")}
          </button>
        )}
      </div>
      {/* Every screen is drawn in a frame of fixed height (overflowing content scrolls inside the frame). A screen that holds a stage cannot take its height from its content */}
      <div
        data-ex12-screen
        style={{ position: "relative", height, display: "flex", flexDirection: "column", overflow: "auto" }}
      >
        <ScreenView screen={screen} />
      </div>
    </section>
  )
}

// A screen that shows a label (reads the value passed to it and whether it is the current screen)
export function Ex12Panel() {
  const me = useScreen(EX12_PANEL)
  return (
    <button type="button" data-ex12-panel data-current={me.current} data-shown={me.shown}>
      {me.props.label}
    </button>
  )
}

// Switches placed in the row above the stage: stack vertically, one at a time, add a panel, add a book screen
export function Ex12Switch() {
  const t = useMessages(kit)
  const { setScreenArrangement, openScreen } = useActions()
  const { open } = useScreens()
  const added = usePluginState(kit, EX12_ADDED)
  const setAdded = useSetPluginState(kit, EX12_ADDED)
  const addPanel = () => {
    setAdded(added + 1)
    open(EX12_PANEL, { label: `${t("panel")} ${added + 1}` })
  }
  return (
    <div data-ex12-switch>
      <button type="button" onClick={() => setScreenArrangement(EX12_STACK.id)}>
        {t("showStacked")}
      </button>
      <button type="button" onClick={() => setScreenArrangement(ONE_SCREEN)}>
        {t("showOne")}
      </button>
      <button type="button" onClick={addPanel}>
        {t("addPanel")}
      </button>
      <button type="button" onClick={() => openScreen(BOOK_SCREEN, {})}>
        {t("addBooks")}
      </button>
    </div>
  )
}
