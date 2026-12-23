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

export const MANUAL_UI = definePluginUi(MANUAL_PLUGIN, {
  widgets: [NOTICE, MANUALS_ROW],
  systemFolderIcons: {
    [FOLDER.id]: (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
        <rect x="4" y="2" width="17" height="20" rx="2" fill="#C3624B" />
        <path stroke="#8D4034" strokeWidth="2" d="M7 2V22" />
        <path stroke="#EEBDA2" strokeWidth="2" strokeLinecap="round" d="M2 6H7M2 12H7M2 18H7" />
        <path stroke="white" strokeLinecap="round" strokeWidth="2" d="M11 9C11 5 18 5 17 9C17 11 14 11 14 13" />
        <circle cx="14" cy="16.7" r="1.25" fill="white" />
      </svg>
    ),
  },
})

declare module "../../core/catalog" {
  interface WidgetTable {
    "@matomezu/manual:manuals-row": typeof MANUALS_ROW
    "@matomezu/manual:manual-notice": typeof NOTICE
  }
}
