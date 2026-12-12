// ex13 UI: widget that draws the memo screen. It can be placed in the slot of its own screen definition's id (it is placed even without `place`)
import { definePluginUi, defineWidget, useActions, useMessages, useRecords, useScreen, useScreens } from "matomezu/ui"
import { EX13, MEMO, MEMO_DONE, MEMO_SCREEN } from "."
import { kit } from "./kit"

// Memo screen: up to 50 undone memos of the given board, newest first. × closes it, + opens the screen of the next board, ✓ marks a memo done
function MemoScreenView() {
  const t = useMessages(kit)
  const me = useScreen(MEMO_SCREEN) // This screen: the value passed, whether it is visible, whether it is the current screen
  const { open, close } = useScreens() // Open a screen / close this one
  const { perform } = useActions()
  // Read: up to 50 undone memos of this board, newest first
  const memos = useRecords(MEMO.id, {
    where: [
      { key: "board", eq: me.props.board },
      { key: "doneAt", is: "absent" },
    ],
    order: { key: "order", dir: "desc" },
    limit: 50,
  })
  return (
    <section>
      <h1>
        {t("memos")} {me.props.board}
      </h1>
      <button type="button" onClick={() => close()}>
        ×
      </button>
      <button type="button" onClick={() => open(MEMO_SCREEN, { board: `${me.props.board}-2` })}>
        +
      </button>
      <ul>
        {memos.map(m => (
          <li key={m.id}>
            {m.text}
            <button type="button" onClick={() => perform(MEMO_DONE.id, {}, { record: m.id })}>
              ✓
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

export const EX13_SCREEN_VIEW = defineWidget({
  id: kit.name("memo-screen-view"),
  slots: [MEMO_SCREEN.id],
  view: MemoScreenView,
})

export const EX13_UI = definePluginUi(EX13, { widgets: [EX13_SCREEN_VIEW] })

export default EX13_UI

declare module "matomezu/catalog" {
  interface WidgetTable {
    "ex13:memo-screen-view": typeof EX13_SCREEN_VIEW
  }
}
