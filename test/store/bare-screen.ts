// 道具を使わない所を試すための、鳥の道具の組を持ち、見せている物（SHOWN_IN_BARE）が "tools" の間だけ道具を使うスクリーン
import { z } from "zod"
import { TOOLS_ON_CONTROL_CENTER } from "../../web/src/core/def/screen-def"
import { defineMessages } from "../../web/src/core/i18n/messages"
import { NO_RECORD } from "../../web/src/core/records"
import { pluginKit } from "../../web/src/store/kit"
import { definePlugin } from "../../web/src/store/plugin"

const bare = pluginKit("bare", defineMessages({ Bare: { en: "Bare" } }))
const shown = bare.definePluginStateOf<string>()({ id: "shown", scope: "screen" })
export const SHOWN_IN_BARE = shown.id
const screen = bare.defineScreen({
  id: "screen",
  title: "Bare",
  aiDescription: "A screen.",
  props: z.strictObject({}),
  tools: "@matomezu/base:select-bird",
  shownToVisitors: true,
  toolsOn: read => (read(shown) === "tools" ? TOOLS_ON_CONTROL_CENTER : NO_RECORD),
})

interface BareStore {
  use(plugins: readonly ReturnType<typeof definePlugin>[]): void
  actions: { openScreen(def: string, props: unknown): boolean; makeScreenCurrent(id: string): void }
  state: { getState(): { window: { screens: readonly { id: string; def: string }[] } } }
}

// 道具を使わないスクリーンを足して開き、カレントにして、その 1 枚の id を返す（store.use は足した物を置き換えるので、ほかに足す物は added で渡す）
export function bareScreen(store: BareStore, added: readonly ReturnType<typeof definePlugin>[] = []): string {
  store.use([...added, definePlugin(bare.plugin({ pluginStates: [shown], screens: [screen] }))])
  store.actions.openScreen(screen.id, {})
  const id = store.state.getState().window.screens.find(s => s.def === screen.id)?.id ?? ""
  store.actions.makeScreenCurrent(id)
  return id
}
