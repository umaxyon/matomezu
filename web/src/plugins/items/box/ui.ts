// 箱の見た目: 箱と内包ボックスのビューとアイコン（同じ）と注意書き・見出しのビューとアイコン、編集のダイアログ
import { definePluginUi } from "../../../plugin-api/ui"
import { BOX_PLUGIN } from "."
import { EditBoxDialog } from "./BoxDialog"
import { BoxView, NestBoxView } from "./BoxView"
import { BOX, BOX_EDIT_DIALOG, NEST_BOX } from "./box"
import { HeadingView } from "./HeadingView"
import { HEADING } from "./heading"
import { BOX_ICON, HEADING_ICON, NOTICE_ICON } from "./icons"
import { EditNoticeDialog } from "./NoticeDialog"
import { NoticeView } from "./NoticeView"
import { NOTICE, NOTICE_EDIT_DIALOG } from "./notice"

const BOX_ITEM_UI = { view: BoxView, icon: BOX_ICON }
const BOX_DIALOG_VIEWS = {
  [BOX_EDIT_DIALOG.id]: EditBoxDialog,
  [NOTICE_EDIT_DIALOG.id]: EditNoticeDialog,
}

export const BOX_UI = definePluginUi(BOX_PLUGIN, {
  items: {
    [BOX.id]: BOX_ITEM_UI,
    [NEST_BOX.id]: { ...BOX_ITEM_UI, view: NestBoxView },
    [NOTICE.id]: { view: NoticeView, icon: NOTICE_ICON },
    [HEADING.id]: { view: HeadingView, icon: HEADING_ICON },
  },
  dialogViews: BOX_DIALOG_VIEWS,
})
