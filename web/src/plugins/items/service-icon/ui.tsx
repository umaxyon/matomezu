// サービスアイコンの見た目: 形のビューとツールボックスのアイコン、追加と編集のダイアログ
import { definePluginUi } from "../../../plugin-api/ui"
import { SERVICE_ICON_PLUGIN } from "."
import { AddServiceIconDialog, EditServiceIconDialog } from "./ServiceIconDialog"
import { ServiceIconShapeView } from "./ServiceIconShapeView"
import { ADD_DIALOG, EDIT_DIALOG, SERVICE_ICON_SHAPE } from "./service-icon"

const ICON = (
  <svg
    viewBox="0 0 24 24"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    aria-hidden="true"
  >
    <rect x="3" y="3" width="7.5" height="7.5" rx="1" />
    <rect x="13.5" y="3" width="7.5" height="7.5" rx="1" />
    <rect x="3" y="13.5" width="7.5" height="7.5" rx="1" />
    <path d="M17.25 13.5v7.5M13.5 17.25h7.5" />
  </svg>
)

export const SERVICE_ICON_UI = definePluginUi(SERVICE_ICON_PLUGIN, {
  items: { [SERVICE_ICON_SHAPE.id]: { view: ServiceIconShapeView, icon: ICON } },
  dialogViews: { [ADD_DIALOG.id]: AddServiceIconDialog, [EDIT_DIALOG.id]: EditServiceIconDialog },
})
