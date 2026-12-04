// ダイアログの置き場（ウィジェット dialog-host）: store の開いているダイアログ（dialog）を、その id の中身（プラグインが結んだビュー）で、開くときに渡された値と一緒に描く。
// 中のビューの描いている場所は、開いた場所（ステージか、ステージを持たないスクリーン。ui/scope.tsx）。描いている場所のスクリーン（ui/screen-context.tsx）は、開いたスクリーン
// （ステージから開いたなら、そのステージを並べているスクリーン。中のビューがスクリーンごとのプラグイン状態を読み書きできる）。
// ダイアログの定義が edits を持てば、開いている間、その物に編集ロックを掛ける（ページの id ならそのページ、バインダの id なら開いたステージのブックの中のバインダか、開いているブックの外のバインダ、ほかは開いたステージで開いているページの中の物）

import { fail } from "../../../core/errors"
import { outsideBinderIn } from "../../../core/folders-tree"
import { NOTHING_OPENED, openedBook, shownPageId } from "../../../core/stage"
import { currentScreen, shownScreens, stageIn } from "../../../core/window"
import { NO_BOOK, NO_OUTSIDE_BINDER } from "../../../store/commands/def"
import { openedAt } from "../../../store/dialogs"
import { DialogViewScope } from "../../../ui/dialog-view-scope"
import { ActsOnScope } from "../../../ui/scope"
import { ScreenProvider } from "../../../ui/screen-context"
import { useCatalog, useInstance, useMatomezuState, useStoreActions, useUiCatalog } from "../../../ui/store-context"
import { openedLineup } from "../pages/opened-lineup"
import { useEditLock } from "../utils/useEditLock"
import { locksOf } from "./locks"

export function DialogHost() {
  const dialog = useMatomezuState(s => s.dialog)
  const opened = useMatomezuState(
    s => (s.dialog ? stageIn(s.window, s.dialog.stage)?.opened : undefined) ?? NOTHING_OPENED,
  )
  const book = useMatomezuState(s => openedBook(s.books, opened))
  const binder = useMatomezuState(
    s => (opened !== NOTHING_OPENED && outsideBinderIn(s, opened.outermost.id)) || NO_OUTSIDE_BINDER,
  )
  const core = useInstance().catalog.core
  const screenId = dialog?.screen
  const screenDef = useMatomezuState(s => s.window.screens.find(x => x.id === screenId)?.def)
  const screenProps = useMatomezuState(s => s.window.screens.find(x => x.id === screenId)?.props)
  const current = useMatomezuState(s => currentScreen(s.window).id === screenId)
  const shown = useMatomezuState(s => screenId !== undefined && shownScreens(core, s.window).includes(screenId))
  const { closeDialog } = useStoreActions()
  const ui = useUiCatalog()
  const dialogs = useCatalog().store.dialogs
  const def = dialog ? dialogs.get(dialog.id) : undefined
  if (!dialog) return null
  const View = ui.dialogViews.get(dialog.id) ?? fail("E109", { kind: "dialog", id: dialog.id })
  const lineup = openedLineup(book ?? NO_BOOK, binder)
  const locks = locksOf(lineup, shownPageId(opened), def?.edits?.(dialog.args) ?? [])
  return (
    <ActsOnScope at={openedAt(dialog)}>
      {locks.map(l => (
        <Lock key={l.within} within={l.within} ids={l.ids} />
      ))}
      <DialogViewScope>
        {screenDef === undefined ? (
          <View key={`${dialog.id}:${dialog.stage}`} args={dialog.args as never} onClose={closeDialog} />
        ) : (
          <ScreenProvider screen={{ id: dialog.screen, def: screenDef, props: screenProps, shown, current }}>
            <View key={`${dialog.id}:${dialog.stage}`} args={dialog.args as never} onClose={closeDialog} />
          </ScreenProvider>
        )}
      </DialogViewScope>
    </ActsOnScope>
  )
}

function Lock({ within, ids }: { within: string; ids: readonly string[] }) {
  useEditLock(within, ids)
  return null
}
