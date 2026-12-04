// ダイアログ・右クリックのメニューを開いた場所（store/dialogs.ts の OpenedPlace）の中で描く: 描いている場所は開いた場所（scope.tsx）、
// 描いている場所のスクリーン（screen-context.tsx）は開いたスクリーン（ステージから開いたなら、そのステージを並べているスクリーン。中のビューがスクリーンごとのプラグイン状態を読み書きできる）
import type { ReactNode } from "react"
import { currentScreen, shownScreens } from "../core/window"
import { type OpenedPlace, openedAt } from "../store/dialogs"
import { ActsOnScope } from "./scope"
import { type ScreenHere, ScreenProvider } from "./screen-context"
import { useInstance, useMatomezuState } from "./store-context"

// 開いているスクリーン id の、描いている場所としての値（開いていなければ undefined）
export function useOpenedScreen(id: string): ScreenHere | undefined {
  const catalog = useInstance().catalog.core
  const def = useMatomezuState(s => s.window.screens.find(x => x.id === id)?.def)
  const props = useMatomezuState(s => s.window.screens.find(x => x.id === id)?.props)
  const current = useMatomezuState(s => currentScreen(s.window).id === id)
  const shown = useMatomezuState(s => shownScreens(catalog, s.window).includes(id))
  return def === undefined ? undefined : { id, def, props, shown, current }
}

export function InOpenedPlace({ place, children }: { place: OpenedPlace; children: ReactNode }) {
  const screen = useOpenedScreen(place.screen)
  return (
    <ActsOnScope at={openedAt(place)}>
      {screen ? <ScreenProvider screen={screen}>{children}</ScreenProvider> : children}
    </ActsOnScope>
  )
}
