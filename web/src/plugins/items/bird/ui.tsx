// 鳥の見た目: 形のビューとツールボックスのアイコン、追加と編集のダイアログ
import { definePluginUi } from "../../../plugin-api/ui"
import { BIRD_PLUGIN } from "."
import { AddBirdDialog, EditBirdDialog } from "./BirdDialog"
import { BirdShapeView } from "./BirdShapeView"
import { ADD_DIALOG, BIRD_SHAPE, EDIT_DIALOG } from "./bird"

// 旗を持つ正面の鳥（塗りの濃さは、ほかのシェイプのアイコンと同じ）
const ICON = (
  <svg
    viewBox="0 0 24 24"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.2"
    strokeLinejoin="round"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path
      d="M14.2 9.5 16.3 2.6C18.3 1.6 20 4.4 22.6 3.6L21.4 5.9 22 8.2C19.4 8.8 17.8 6.6 15.2 7.4"
      fill="currentColor"
      fillOpacity=".36"
    />
    <path
      d="M2.8 20.5C1.2 17 2.2 14.6 3 12.8 2.6 8.6 5 6 8.6 6S14.6 8.6 14.2 12.8C15 14.6 16 17 14.4 20.5Z"
      fill="currentColor"
      fillOpacity=".18"
    />
    <path d="M5.2 20.5C4.6 17.4 5.6 15.4 8.6 15.4S12.6 17.4 12 20.5M6 20.5V22.4M11.2 20.5V22.4" />
    <path d="M7.3 11.6H9.9L8.6 15Z" fill="currentColor" fillOpacity=".36" />
    <path d="M5.7 11.2V11.3M11.5 11.2V11.3" strokeWidth="2" />
  </svg>
)

export const BIRD_UI = definePluginUi(BIRD_PLUGIN, {
  items: { [BIRD_SHAPE.id]: { view: BirdShapeView, icon: ICON } },
  dialogViews: { [ADD_DIALOG.id]: AddBirdDialog, [EDIT_DIALOG.id]: EditBirdDialog },
})
