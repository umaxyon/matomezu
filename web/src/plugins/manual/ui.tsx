// ヘルプセンターにマニュアルの入口を置く。
// 原本を開いたとき、書名の横に読み取り専用と示す。
import {
  definePluginUi,
  defineWidget,
  NO_BACKYARD_ENTRY,
  useBackyardEntry,
  useBook,
  useMessages,
} from "../../plugin-api/ui"
import { UsageTourRow } from "../base/ui"
import { FOLDER, MANUAL_PLUGIN, ORIGINALS } from "."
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

function ManualsRow() {
  const t = useMessages(kit)
  return <UsageTourRow title={t("Manuals")} systemFolder={FOLDER.id} />
}

const MANUALS_ROW = defineWidget({
  id: kit.name("manuals-row"),
  slots: ["@matomezu/base:usage-tour-rows"],
  view: ManualsRow,
})
export const MANUAL_UI = definePluginUi(MANUAL_PLUGIN, { widgets: [NOTICE, MANUALS_ROW] })

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/manual:manuals-row": typeof MANUALS_ROW
    "@matomezu/manual:manual-notice": typeof NOTICE
  }
}
