// ページタブとページ一覧の見た目: ページのタブのウィジェットと、ページ一覧のウィジェットと、それらの右クリックのメニュー

import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { LIBRARY_ADD_PAGE_MENU } from "../library/commands"
import { STAGE_SIDE } from "../workspace/slots"
import { STAGE_SLOTS } from "../workspace/ui"
import {
  ADD_PAGE_MENU,
  BINDER_CONTEXT,
  FOOTER_ROW_CONTEXT,
  PAGE_CONTEXT,
  PAGE_LIST_CONTEXT,
  REFERENCE_CONTEXT,
} from "."
import { useAddPageInRows, useAddPageRows } from "./AddPageMenu"
import { useFooterRowRows } from "./FooterRowMenu"
import { PageList } from "./PageList"
import { PageTabs } from "./PageTabs"

export const PAGE_TABS = defineWidget({
  id: kit.name("page-tabs"),
  title: kit.message("Page tabs"),
  slots: STAGE_SLOTS,
  contextMenus: [PAGE_CONTEXT, BINDER_CONTEXT, REFERENCE_CONTEXT, ADD_PAGE_MENU],
  view: PageTabs,
})

// ページ一覧（ステージの左の列。バインダにまとまるタイプのページを開いている間だけ描く）。ページの右クリックでメニュー page-list-context
export const PAGE_LIST = defineWidget({
  id: kit.name("page-list"),
  title: kit.message("Page list"),
  slots: [STAGE_SIDE],
  contextMenus: [PAGE_LIST_CONTEXT],
  view: PageList,
})

declare module "../../../core/catalog" {
  interface ContextMenuTable {
    "@matomezu/base:page-context": { page: string } // ページタブのページ（右クリックしたページの id）
    "@matomezu/base:binder-context": { binder: string } // ページタブのバインダ（右クリックしたバインダの id）
    "@matomezu/base:reference-context": { reference: string } // ページタブの参照エントリ（右クリックした参照エントリの id）
    "@matomezu/base:page-list-context": { page: string } // ページ一覧のページ（右クリックしたページの id）
    "@matomezu/base:add-page-menu": { first: string | null } // 先頭に並べるタイプ（開いているページのタイプ。無ければ null）
    "@matomezu/base:footer-row-context": { book: string } // フッタ行のステージのブック（その並びを選ぶ）
  }
}

// メニューが自分で出す行
export const PAGE_CONTEXT_MENU_ROWS = {
  [ADD_PAGE_MENU]: useAddPageRows,
  [LIBRARY_ADD_PAGE_MENU]: useAddPageInRows,
  [FOOTER_ROW_CONTEXT]: useFooterRowRows,
}
