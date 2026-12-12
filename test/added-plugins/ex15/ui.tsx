// ex15 UI: widget that draws the shelf screen. It lists the entries right under a folder, and pressing a folder, book or binder row goes into it
import {
  definePluginUi,
  defineWidget,
  NO_FOLDER,
  useFolderEntries,
  useMessages,
  usePluginState,
  useResetPluginState,
  useSetPluginState,
} from "matomezu/ui"
import { EX15, SHELF_FOLDED, SHELF_FOLDER, SHELF_SCREEN } from "."
import { kit } from "./kit"

function ShelfScreenView() {
  const t = useMessages(kit)
  const folded = usePluginState(kit, SHELF_FOLDED) === true
  const setFolded = useSetPluginState(kit, SHELF_FOLDED)
  const resetFolded = useResetPluginState(kit, SHELF_FOLDED)
  const folder = usePluginState(kit, SHELF_FOLDER)
  const setFolder = useSetPluginState(kit, SHELF_FOLDER)
  // Read: the entries right under this folder (in order; `NO_FOLDER` if there is no folder)
  const found = useFolderEntries(folder)
  const entries = found === NO_FOLDER ? [] : found
  return (
    <section>
      <h1>{t("shelf")}</h1>
      <button type="button" onClick={() => (folded ? resetFolded() : setFolded(true))}>
        {t(folded ? "unfold" : "fold")}
      </button>
      {/* Even when folded it stays drawn and is hidden (`shownLibraryAppearances` of the screen definition answers that it is not shown) */}
      <ul hidden={folded}>
        {entries.map(e => (
          <li key={e.id}>
            {e.kind === "page" ? (
              e.name
            ) : (
              <button type="button" onClick={() => setFolder(e.id)}>
                {e.name}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

export const EX15_SCREEN_VIEW = defineWidget({
  id: kit.name("shelf-screen-view"),
  slots: [SHELF_SCREEN.id],
  view: ShelfScreenView,
})

export const EX15_UI = definePluginUi(EX15, { widgets: [EX15_SCREEN_VIEW] })

export default EX15_UI

declare module "matomezu/catalog" {
  interface WidgetTable {
    "ex15:shelf-screen-view": typeof EX15_SCREEN_VIEW
  }
}
