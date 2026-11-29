// コントロールセンターのプラグインの見た目: コントロールセンターがカレントスクリーンのときの画面と、コンテンツエリアに出す画面（プロジェクト・書庫・郵便箱）と、退室の確認のダイアログ。
// 画面は横断検索の左サイドパネルを開くので、それが開けるスロットを opens に書く。郵便箱の画面は選んだ郵便の下のボタンのスロットを開き、書庫の画面（LibraryView）が開く右クリックのメニューは contextMenus に書く
import type { ReactNode } from "react"
import type { MessageKey, NO_STATE } from "../../plugin-api"
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { LIBRARY_CONTEXT_MENUS, MAIL_ACTIONS, WIDE_SEARCH_OPENS } from "../base/ui"
import { CONTROL_CENTER_PLUGIN } from "."
import {
  CONTROL_CENTER_SCREEN,
  type Picked,
  REFRESH_ASK_DIALOG,
  VISITOR_LEAVE_DIALOG,
  WORKROOM_LEAVE_DIALOG,
} from "./control-center"
import { LibraryIcon, MailIcon, ProjectIcon } from "./icons"
import { kit } from "./kit"
import { LibraryArea } from "./LibraryArea"
import { MailboxArea } from "./MailboxArea"
import { ProjectsArea } from "./ProjectsArea"
import { RefreshAskDialog } from "./RefreshAskDialog"
import { ControlCenterScreen } from "./Screen"
import {
  BELOW_PARTICIPANTS,
  CONTENT_AREA_EXTRA,
  CONTENT_AREAS,
  LIBRARY_AREA,
  MAILBOX_AREA,
  PICKED_DETAIL,
  PROJECTS,
  PROJECTS_AREA,
  SIDE,
  WORKROOM_COLUMNS,
  WORKROOM_ROW_LINE,
} from "./slots"
import { VisitorLeaveDialog } from "./VisitorLeaveDialog"
import { WorkroomLeaveDialog } from "./WorkroomLeaveDialog"

export const CONTROL_CENTER_SCREEN_WIDGET = defineWidget({
  id: kit.name("screen"),
  slots: [CONTROL_CENTER_SCREEN.id],
  opens: [
    ...WIDE_SEARCH_OPENS,
    SIDE,
    BELOW_PARTICIPANTS,
    PICKED_DETAIL,
    CONTENT_AREAS,
    WORKROOM_COLUMNS,
    WORKROOM_ROW_LINE,
  ],
  view: ControlCenterScreen,
})

// コンテンツエリアに出す画面（スロット content-areas に置く。並びは既定の UI マッピングで、郵便箱・書庫・プロジェクト）
export const PROJECTS_AREA_WIDGET = defineWidget({
  id: PROJECTS_AREA,
  slots: [CONTENT_AREAS],
  opens: [PROJECTS],
  [CONTENT_AREA_EXTRA]: { title: kit.message("Projects"), icon: <ProjectIcon />, frame: "workroom" },
  view: ProjectsArea,
})

export const LIBRARY_AREA_WIDGET = defineWidget({
  id: LIBRARY_AREA,
  slots: [CONTENT_AREAS],
  contextMenus: [...LIBRARY_CONTEXT_MENUS],
  [CONTENT_AREA_EXTRA]: { title: kit.message("Library"), icon: <LibraryIcon />, frame: "retreat" },
  view: LibraryArea,
})

export const MAILBOX_AREA_WIDGET = defineWidget({
  id: MAILBOX_AREA,
  slots: [CONTENT_AREAS],
  opens: [MAIL_ACTIONS],
  [CONTENT_AREA_EXTRA]: { title: kit.message("Mailbox"), icon: <MailIcon />, frame: "workroom" },
  view: MailboxArea,
})

// スロット content-areas に置く物の、利用者パネルのボタンの名前（文言の鍵）と絵と、ワークルームの枠を下に残すか（workroom）、退かせて全部を使うか（retreat）。
// 画面いっぱいを使う間（最大化）は、useControlCenterMaximize で名乗る（左の列とワークルームの枠が退く）
export type ContentAreaDef = { title: MessageKey; icon: ReactNode; frame: "workroom" | "retreat" }

export const CONTROL_CENTER_UI = definePluginUi(CONTROL_CENTER_PLUGIN, {
  widgets: [CONTROL_CENTER_SCREEN_WIDGET, PROJECTS_AREA_WIDGET, LIBRARY_AREA_WIDGET, MAILBOX_AREA_WIDGET],
  dialogViews: {
    [WORKROOM_LEAVE_DIALOG.id]: WorkroomLeaveDialog,
    [VISITOR_LEAVE_DIALOG.id]: VisitorLeaveDialog,
    [REFRESH_ASK_DIALOG.id]: RefreshAskDialog,
  },
})

declare module "../../core/catalog" {
  interface SlotTable {
    "@matomezu/control-center:side": Record<string, never> // 左の列の、利用者パネルと参加者の一覧の間（何も受け取らない）
    "@matomezu/control-center:below-participants": { picked: Picked | typeof NO_STATE } // 左の列の、参加者の一覧の下（選んでいる物を受け取る。選んでいなければ NO_STATE）
    "@matomezu/control-center:picked-detail": { id: string } // 右の下の枠（選んでいる物の種類を名乗る 1 つだけ。そのレコードの id を受け取る）
    "@matomezu/control-center:projects": Record<string, never> // プロジェクトの画面の上の領域（何も受け取らない）
    "@matomezu/control-center:content-areas": Record<string, never> // コンテンツエリアに出す画面（何も受け取らない。出している 1 つのほかは描いたまま隠す）
    "@matomezu/control-center:workroom-columns": { workroom: string } // ワークルームの枠の、情報の列の右に並べる列（選んでいるワークルームの id を受け取る）
    "@matomezu/control-center:workroom-row-line": { workroom: string; admin: boolean; empty: boolean } // 参加者の一覧の、参加済みと空室の行の名前の下（その行のワークルームの id と、管理者か・空室かを受け取る。行は何行でもよい。中のボタンは押しを受け、ほかの所の押しは下の、行を選ぶボタンへ通る）
  }
  interface WidgetTable {
    "@matomezu/control-center:screen": typeof CONTROL_CENTER_SCREEN_WIDGET
    "@matomezu/control-center:projects-area": typeof PROJECTS_AREA_WIDGET
    "@matomezu/control-center:library-area": typeof LIBRARY_AREA_WIDGET
    "@matomezu/control-center:mailbox-area": typeof MAILBOX_AREA_WIDGET
  }
  interface WidgetExtras {
    "@matomezu/control-center:content-area"?: ContentAreaDef // スロット content-areas に置く物（ContentAreaDef）
  }
}
