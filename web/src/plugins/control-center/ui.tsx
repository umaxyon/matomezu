// コントロールセンターのプラグインの見た目: コントロールセンターがカレントスクリーンのときの画面と、コンテンツエリアに出す画面（プロジェクト・書庫・郵便箱）と、退室の確認のダイアログ。
// 画面は横断検索の左サイドパネルを開くので、それが開けるスロットを opens に書く。フッタフレームのワークルームの詳しい所は、選んだ物の種類ごとのスロットとワークルームの枠の列を開く。郵便箱の画面は選んだ郵便の下のボタンのスロットを開き、書庫の画面（LibraryView）が開く右クリックのメニューは contextMenus に書く
import type { ReactNode } from "react"
import type { CommandId, DialogTaking, MessageKey, NO_STATE, WidgetId } from "../../plugin-api"
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import { LIBRARY_CONTEXT_MENUS, MAIL_ACTIONS, MAIL_MARK, WIDE_SEARCH_OPENS } from "../base/ui"
import { CONTROL_CENTER_PLUGIN } from "."
import {
  LIBRARY_AREA_GO,
  LIBRARY_AREA_SHOW,
  MAILBOX_AREA_GO,
  MAILBOX_AREA_SHOW,
  PROJECTS_AREA_GO,
  PROJECTS_AREA_SHOW,
} from "./content-areas"
import { LibraryArea, MailboxArea, ProjectsArea } from "./content-areas/ui"
import {
  ADMIN_SET_DIALOG,
  CONTROL_CENTER_SCREEN,
  type Picked,
  REFRESH_ASK_DIALOG,
  WORKROOM_LEAVE_DIALOG,
  WORKROOM_PALETTE_DIALOG,
} from "./control-center"
import { LibraryIcon, MailIcon, ProjectIcon } from "./icons"
import { kit } from "./kit"
import type { RowOccupancy } from "./participants"
import { ControlCenterScreen } from "./screen/ui"
import {
  BELOW_PARTICIPANTS,
  CONTENT_AREA_TILE,
  CONTENT_AREAS,
  FOOTER_FRAMES,
  LIBRARY_AREA,
  MAILBOX_AREA,
  PICKED_DETAIL,
  PROJECTS,
  PROJECTS_AREA,
  SIDE,
  WORKROOM_COLUMNS,
  WORKROOM_FOOTER,
  WORKROOM_ROW_LINE,
} from "./slots"
import { TOUR_PICTURES } from "./tour-pictures/ui"
import {
  AdminSetDialog,
  RefreshAskDialog,
  WorkroomFooter,
  WorkroomLeaveDialog,
  WorkroomPaletteDialog,
} from "./workroom/ui"

const CONTROL_CENTER_SCREEN_WIDGET = defineWidget({
  id: kit.name("screen"),
  slots: [CONTROL_CENTER_SCREEN.id],
  opens: [
    ...WIDE_SEARCH_OPENS,
    SIDE,
    BELOW_PARTICIPANTS,
    CONTENT_AREAS,
    FOOTER_FRAMES,
    WORKROOM_ROW_LINE,
    MAIL_ACTIONS,
  ],
  view: ControlCenterScreen,
})

// コンテンツエリアに出す画面（スロット content-areas に置く。並びは既定の UI マッピングで、郵便箱・書庫・プロジェクト）
const PROJECTS_AREA_WIDGET = defineWidget({
  id: PROJECTS_AREA,
  slots: [CONTENT_AREAS],
  opens: [PROJECTS],
  [CONTENT_AREA_TILE]: {
    title: kit.message("Projects"),
    icon: <ProjectIcon />,
    footer: WORKROOM_FOOTER,
    command: PROJECTS_AREA_SHOW.id,
  },
  view: ProjectsArea,
})

const LIBRARY_AREA_WIDGET = defineWidget({
  id: LIBRARY_AREA,
  slots: [CONTENT_AREAS],
  contextMenus: [...LIBRARY_CONTEXT_MENUS],
  [CONTENT_AREA_TILE]: {
    title: kit.message("Library"),
    icon: <LibraryIcon />,
    footer: WORKROOM_FOOTER,
    command: LIBRARY_AREA_SHOW.id,
  },
  view: LibraryArea,
})

// フッタフレームに出す、選んでいる物の詳しい所（スロット footer-frames に置く）
const WORKROOM_FOOTER_WIDGET = defineWidget({
  id: WORKROOM_FOOTER,
  slots: [FOOTER_FRAMES],
  opens: [PICKED_DETAIL, WORKROOM_COLUMNS],
  view: WorkroomFooter,
})

const MAILBOX_AREA_WIDGET = defineWidget({
  id: MAILBOX_AREA,
  slots: [CONTENT_AREAS],
  opens: [MAIL_ACTIONS, MAIL_MARK],
  [CONTENT_AREA_TILE]: {
    title: kit.message("Mailbox"),
    icon: <MailIcon />,
    footer: WORKROOM_FOOTER,
    command: MAILBOX_AREA_SHOW.id,
  },
  view: MailboxArea,
})

// スロット content-areas に置く物の、利用者パネルのボタンの名前（文言の鍵）と絵と、フッタフレームに出すウィジェット（スロット footer-frames に置いた物の id。書かなければフッタフレームを出さず、コンテンツエリアの全部を使う）。
// command は、その画面に替えるコマンド（書けば、ボタンの吹き出しにそのコマンドに効いているキーを添える）。
// dialog（引数を取らないダイアログの id）を書けば、ボタンは画面を替えずにそのダイアログを開く（何をどこに出すかをダイアログで選んでから画面を替える物。画面はコマンドや戻るで出る）。
// 画面いっぱいを使う間（最大化）は、useControlCenterMaximize で名乗る（左の列とフッタフレームが退く）
type ContentAreaTile = {
  title: MessageKey
  icon: ReactNode
  footer?: WidgetId
  command?: CommandId
  dialog?: DialogTaking<undefined>
}

export const CONTROL_CENTER_UI = definePluginUi(CONTROL_CENTER_PLUGIN, {
  widgets: [
    CONTROL_CENTER_SCREEN_WIDGET,
    PROJECTS_AREA_WIDGET,
    LIBRARY_AREA_WIDGET,
    MAILBOX_AREA_WIDGET,
    WORKROOM_FOOTER_WIDGET,
  ],
  dialogViews: {
    [WORKROOM_LEAVE_DIALOG.id]: WorkroomLeaveDialog,
    [REFRESH_ASK_DIALOG.id]: RefreshAskDialog,
    [ADMIN_SET_DIALOG.id]: AdminSetDialog,
    [WORKROOM_PALETTE_DIALOG.id]: WorkroomPaletteDialog,
  },
  // 右プレスメニューの右プレスボタンに出す絵（利用者パネルのボタンと同じ絵）
  commandIcons: {
    [MAILBOX_AREA_GO.id]: <MailIcon />,
    [LIBRARY_AREA_GO.id]: <LibraryIcon />,
    [PROJECTS_AREA_GO.id]: <ProjectIcon />,
  },
  // 使い方のツアーの絵（開いた右プレスメニューのスクリーンショット。スキンの明暗で描き分ける）
  enumValueIcons: TOUR_PICTURES,
})

declare module "../../core/catalog" {
  interface SlotTable {
    "@matomezu/control-center:side": Record<string, never> // 左の列の、利用者パネルと参加者の一覧の間（何も受け取らない）
    "@matomezu/control-center:below-participants": { picked: Picked | typeof NO_STATE } // 左の列の、参加者の一覧の下（選んでいる物を受け取る。選んでいなければ NO_STATE）
    "@matomezu/control-center:picked-detail": { id: string } // フッタフレームのワークルームの詳しい所（選んでいる物の種類を名乗る 1 つだけ。そのレコードの id を受け取る）
    "@matomezu/control-center:projects": Record<string, never> // プロジェクトの画面の上の領域（何も受け取らない）
    "@matomezu/control-center:content-areas": Record<string, never> // コンテンツエリアに出す画面（何も受け取らない。出している 1 つのほかは描いたまま隠す）
    "@matomezu/control-center:footer-frames": Record<string, never> // フッタフレームの中身（何も受け取らない。出している画面が名指す 1 つを描く）
    "@matomezu/control-center:workroom-columns": { workroom: string } // ワークルームの枠の、情報の列の右に並べる列（選んでいるワークルームの id を受け取る）
    "@matomezu/control-center:workroom-row-line": { workroom: string; admin: boolean; occupancy: RowOccupancy } // 参加者の一覧の、参加済みと空室（と様子の分からない）行の名前の下（その行のワークルームの id と、管理者か・人がいるか（participants/rows.ts の RowOccupancy）を受け取る。行は何行でもよい。中のボタンは押しを受け、ほかの所の押しは下の、行を選ぶボタンへ通る）
  }
  interface WidgetTable {
    "@matomezu/control-center:screen": typeof CONTROL_CENTER_SCREEN_WIDGET
    "@matomezu/control-center:projects-area": typeof PROJECTS_AREA_WIDGET
    "@matomezu/control-center:library-area": typeof LIBRARY_AREA_WIDGET
    "@matomezu/control-center:mailbox-area": typeof MAILBOX_AREA_WIDGET
    "@matomezu/control-center:workroom-footer": typeof WORKROOM_FOOTER_WIDGET
  }
  interface WidgetExtras {
    "@matomezu/control-center:content-area-tile"?: ContentAreaTile // スロット content-areas に置く物（ContentAreaTile）
  }
}
