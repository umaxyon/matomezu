// ページタブとページ一覧の右クリックのメニューと、ページタブの＋が開くメニューと、フッタ行の空きの右クリックのメニュー（id）

import { kit } from "../kit"

// ページタブのページの右クリックのメニュー
export const PAGE_CONTEXT = kit.name("page-context")
// ページタブのバインダの右クリックのメニュー
export const BINDER_CONTEXT = kit.name("binder-context")
// ページタブの参照エントリの右クリックのメニュー
export const REFERENCE_CONTEXT = kit.name("reference-context")
// ページ一覧のページの右クリックのメニュー（ページタブのメニューに、ここにページを足すが加わる）
export const PAGE_LIST_CONTEXT = kit.name("page-list-context")
// ページタブの＋が開く、ページのタイプの一覧のメニュー
export const ADD_PAGE_MENU = kit.name("add-page-menu")
// フッタ行の空きの右クリックのメニュー: そのブックの並び（ページタブと同じ物）を選ぶ
export const FOOTER_ROW_CONTEXT = kit.name("footer-row-context")
