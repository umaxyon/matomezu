// Tabs placed in the row above the stage in ex10 (pressing one changes the plugin state `tab`, which is kept in the address)
import { useMessages, usePluginState, useSetPluginState } from "matomezu/ui"
import { EX10_TAB } from "."
import { kit } from "./kit"

export function Ex10Tabs() {
  const t = useMessages(kit)
  const tab = usePluginState(kit, EX10_TAB)
  const setTab = useSetPluginState(kit, EX10_TAB)
  return (
    <div data-ex10-tabs data-tab={tab}>
      <button type="button" aria-pressed={tab === "one"} onClick={() => setTab("one")}>
        {t("tabOne")}
      </button>
      <button type="button" aria-pressed={tab === "two"} onClick={() => setTab("two")}>
        {t("tabTwo")}
      </button>
    </div>
  )
}
