// ページタブとページ一覧の右クリックのメニューと、ページタブの＋が開くメニュー（id）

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
