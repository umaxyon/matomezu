// 原本を開いたとき、書名の横に読み取り専用と示す。
import {
  definePluginUi,
  defineWidget,
  NO_BACKYARD_ENTRY,
  useBackyardEntry,
  useBook,
  useMessages,
} from "../../plugin-api/ui"
import { MANUAL_PLUGIN, ORIGINALS } from "."
import { kit } from "./kit"

function ManualNotice() {
  const t = useMessages(kit)
  const entry = useBackyardEntry(useBook())
  return entry !== NO_BACKYARD_ENTRY && entry.backyard === ORIGINALS.id ? <span>{t("Read-only")}</span> : null
}

const NOTICE = defineWidget({
  id: kit.name("manual-notice"),
  slots: ["@matomezu/base:book-name-tail"],
  view: ManualNotice,
})
export const MANUAL_UI = definePluginUi(MANUAL_PLUGIN, { widgets: [NOTICE] })

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/manual:manual-notice": typeof NOTICE
  }
}
