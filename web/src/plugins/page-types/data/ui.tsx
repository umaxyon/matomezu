// データの見た目: データのビューとアイコン、編集のダイアログ、データセットのページのビューとアイコン。末尾で、データセットの行番号が開く右クリックのメニューを core/catalog.ts に書き足す
import { definePluginUi } from "../../../plugin-api/ui"
import { MENU_ICONS } from "../../base/ui"
import { DATA_PLUGIN } from "."
import { CHART, CHART_EDIT_DIALOG } from "./chart"
import { ChartItemView, EditChartDialog } from "./chart/ui"
import { DATASET, DATASET_CONTEXT, DATASET_PRESENTATION, DATASET_ROW_CONTEXT, DATASETS, type RowRef } from "./dataset"
import { DatasetExample, DatasetView } from "./dataset/ui"
import { kit } from "./kit"
import { MENU_ROW_ICONS } from "./menu-icons"

// ツールボックスのアイコン（見出しの行と罫線の表）
const CHART_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <rect x="4" y="5" width="16" height="14" rx="1.5" />
    <path d="M4 9.5h16M4 14h16M10 5v14" />
  </svg>
)

export const DATA_UI = definePluginUi(DATA_PLUGIN, {
  // 利用者がパーツポジションで項目を隠せる右クリックのメニュー
  contextMenus: [
    { id: kit.name("dataset-context"), title: kit.message("Right-click: dataset"), kind: "page" },
    { id: kit.name("sheet-row-context"), title: kit.message("Right-click: dataset row") },
  ],
  pageTypeIcons: {
    [DATASET.id]: (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
        <rect x="2" y="4" width="20" height="16" rx="2" fill="#AAD3D5" />
        <path d="M2 6q0-2 2-2h16q2 0 2 2v3H2z" fill="#437D89" />
        <path d="M5 12h14m-14 4h14m-9-6v8" stroke="#427682" strokeWidth="1.8" />
      </svg>
    ),
  },
  systemFolderIcons: {
    [DATASETS.id]: (
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none">
        <path d="M4 6h15v12H4z" fill="#437D89" />
        <path d="M7 3h14v12H7z" fill="#90C4C9" />
        <path d="M6 8h14v10H6z" fill="#D0E8E9" />
        <path d="M2 12h20l-2 9H4z" fill="#44838D" />
        <path d="M9 16h6" stroke="#D0E8E9" strokeWidth="2" />
      </svg>
    ),
  },
  presentationViews: {
    [DATASET_PRESENTATION.id]: {
      view: DatasetView,
      exampleView: DatasetExample,
      contextMenus: [DATASET_CONTEXT, DATASET_ROW_CONTEXT],
    },
  },
  items: { [CHART.id]: { view: ChartItemView, icon: CHART_ICON } },
  dialogViews: { [CHART_EDIT_DIALOG.id]: EditChartDialog },
  commandIcons: {
    [kit.name("sheet-row-add-above")]: MENU_ROW_ICONS.addAbove,
    [kit.name("sheet-row-add-below")]: MENU_ICONS.addBelow,
    [kit.name("sheet-row-remove")]: MENU_ICONS.delete,
  },
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/data:dataset-context": Record<string, never> // データセットのページ（行番号の外。何も受け取らない）
    "@matomezu/data:sheet-row-context": { row: RowRef } // データセットの行（右クリックした行番号の行）
  }
}
