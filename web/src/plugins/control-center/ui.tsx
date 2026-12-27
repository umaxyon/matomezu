// コントロールセンターのプラグインの見た目: コントロールセンターがカレントスクリーンのときの画面と、コンテンツエリアに出す画面（プロジェクト・書庫・郵便箱）と、退室の確認のダイアログ。
// 横断検索のボタンは横断検索の左サイドパネルを開くので、それが開けるスロットを opens に書く。フッタフレームのワークルームの詳しい所は、選んだ物の種類ごとのスロットとワークルームの枠の列を開く。郵便箱の画面は選んだ郵便の下のボタンのスロットを開き、書庫の画面（LibraryView）が開く右クリックのメニューは contextMenus に書く
import type { ReactNode } from "react"
import type { CommandId, DialogTaking, MessageKey, NO_STATE, WidgetId } from "../../plugin-api"
import { definePluginUi, defineWidget } from "../../plugin-api/ui"
import {
  type LeftSidePanelEntry,
  LIBRARY_CONTEXT_MENUS,
  MAIL_ACTIONS,
  MAIL_MARK,
  tabEntry,
  useMailboxUnread,
  WIDE_SEARCH_OPENS,
  WIDE_SEARCH_TAB,
} from "../base/ui"
import { CONTROL_CENTER_PLUGIN } from "."
import {
  DEVELOPER_LOG_AREA_SHOW,
  LIBRARY_AREA_GO,
  LIBRARY_AREA_SHOW,
  MAILBOX_AREA_GO,
  MAILBOX_AREA_SHOW,
  PROJECTS_AREA_GO,
  PROJECTS_AREA_SHOW,
} from "./content-areas"
import { DeveloperLogArea, LibraryArea, MailboxArea, ProjectsArea } from "./content-areas/ui"
import {
  ADMIN_SET_DIALOG,
  CONTROL_CENTER_SCREEN,
  type Picked,
  REFRESH_ASK_DIALOG,
  SESSION_NAME_DIALOG,
  WORKROOM_LEAVE_DIALOG,
  WORKROOM_PALETTE_DIALOG,
} from "./control-center"
import { DeveloperLogIcon, LibraryIcon, MailIcon, ProjectIcon, SearchIcon } from "./icons"
import { kit } from "./kit"
import type { RowOccupancy } from "./participants"
import { ParticipantListView } from "./participants/ui"
import { ControlCenterScreen, UserPanel } from "./screen/ui"
import {
  CONTENT_AREA_TILE,
  CONTENT_AREAS,
  DEVELOPER_LOG_AREA,
  FOOTER_FRAMES,
  LIBRARY_AREA,
  MAILBOX_AREA,
  NARROW_WITH_PARTICIPANTS,
  PARTICIPANT_LIST,
  PICKED_DETAIL,
  PROJECTS,
  PROJECTS_AREA,
  SIDE_COLUMN,
  USER_PANEL,
  WIDE_SEARCH_TILE,
  WORKROOM_COLUMNS,
  WORKROOM_FOOTER,
  WORKROOM_ROW_LINE,
} from "./slots"
import { TOUR_PICTURES } from "./tour-pictures/ui"
import {
  AdminSetDialog,
  RefreshAskDialog,
  SessionNameDialog,
  WorkroomFooter,
  WorkroomLeaveDialog,
  WorkroomPaletteDialog,
} from "./workroom/ui"

const CONTROL_CENTER_SCREEN_WIDGET = defineWidget({
  id: kit.name("screen"),
  slots: [CONTROL_CENTER_SCREEN.id],
  opens: [SIDE_COLUMN, CONTENT_AREAS, FOOTER_FRAMES, MAIL_ACTIONS],
  view: ControlCenterScreen,
})

// サイドカラムに置く物（スロット side-column。並びは既定の UI マッピングで、利用者パネル・プロジェクトの一覧・参加者リスト・ほかのホスト）
const USER_PANEL_WIDGET = defineWidget({
  id: USER_PANEL,
  title: kit.message("User panel"),
  slots: [SIDE_COLUMN],
  opens: [CONTENT_AREAS],
  view: UserPanel,
})

const PARTICIPANT_LIST_WIDGET = defineWidget({
  id: PARTICIPANT_LIST,
  title: kit.message("Participant list"),
  slots: [SIDE_COLUMN],
  [NARROW_WITH_PARTICIPANTS]: true,
  opens: [WORKROOM_ROW_LINE],
  view: ParticipantListView,
})

// 利用者パネルの横断検索のボタン（スロット content-areas に置く。押すと横断検索の左サイドパネルを開け閉めする）
const WIDE_SEARCH_TILE_WIDGET = defineWidget({
  id: WIDE_SEARCH_TILE,
  title: kit.message("Wide search"),
  slots: [CONTENT_AREAS],
  opens: [...WIDE_SEARCH_OPENS],
  [CONTENT_AREA_TILE]: {
    title: kit.message("Wide search"),
    icon: <SearchIcon />,
    command: "@matomezu/base:wide-search-toggle",
    leftSidePanel: [tabEntry(WIDE_SEARCH_TAB, {})],
  },
  view: () => null,
})

// コンテンツエリアに出す画面（スロット content-areas に置く。並びは既定の UI マッピングで、郵便箱・書庫・プロジェクト・横断検索のボタン）
const PROJECTS_AREA_WIDGET = defineWidget({
  id: PROJECTS_AREA,
  title: kit.message("Projects"),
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
  title: kit.message("Library"),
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
  title: kit.message("Mailbox"),
  slots: [CONTENT_AREAS],
  opens: [MAIL_ACTIONS, MAIL_MARK],
  [CONTENT_AREA_TILE]: {
    title: kit.message("Mailbox"),
    icon: <MailIcon />,
    useCount: useMailboxUnread,
    footer: WORKROOM_FOOTER,
    command: MAILBOX_AREA_SHOW.id,
  },
  view: MailboxArea,
})

const DEVELOPER_LOG_AREA_WIDGET = defineWidget({
  id: DEVELOPER_LOG_AREA,
  title: kit.message("Execution log"),
  slots: [CONTENT_AREAS],
  [CONTENT_AREA_TILE]: {
    title: kit.message("Execution log"),
    icon: <DeveloperLogIcon />,
    command: DEVELOPER_LOG_AREA_SHOW.id,
  },
  view: DeveloperLogArea,
})

// スロット content-areas に置く物の、利用者パネルのボタンの名前（文言の鍵）と絵。ボタンは、次のどれか 1 つ:
// - コンテンツエリアに画面を出す（ウィジェットのビューが画面）。footer はフッタフレームに出すウィジェット（スロット footer-frames に置いた物の id。書かなければフッタフレームを出さず、コンテンツエリアの全部を使う）。
//   dialog（引数を取らないダイアログの id）を書けば、ボタンは画面を替えずにそのダイアログを開く（何をどこに出すかをダイアログで選んでから画面を替える物。画面はコマンドや戻るで出る）
// - leftSidePanel: 左サイドパネルをそのエントリで開け閉めする（画面は出さず、ビューは描かない。そのタブが開けるスロットを opens に書く）
// command は、そのボタンと同じ事をするコマンド（書けば、ボタンの吹き出しにそのコマンドに効いているキーを添える）。
// useCount は、ボタンの角に出す未読の数（0 なら出さない）を読むフック。
// 画面いっぱいを使う間（最大化）は、useControlCenterMaximize で名乗る（サイドカラムとフッタフレームが退く）
type ContentAreaTile = {
  title: MessageKey
  icon: ReactNode
  command?: CommandId
  useCount?: () => number
} & (
  | { footer?: WidgetId; dialog?: DialogTaking<undefined>; leftSidePanel?: never }
  | { leftSidePanel: readonly LeftSidePanelEntry[]; footer?: never; dialog?: never }
)

export const CONTROL_CENTER_UI = definePluginUi(CONTROL_CENTER_PLUGIN, {
  widgets: [
    CONTROL_CENTER_SCREEN_WIDGET,
    USER_PANEL_WIDGET,
    PARTICIPANT_LIST_WIDGET,
    WIDE_SEARCH_TILE_WIDGET,
    PROJECTS_AREA_WIDGET,
    LIBRARY_AREA_WIDGET,
    MAILBOX_AREA_WIDGET,
    DEVELOPER_LOG_AREA_WIDGET,
    WORKROOM_FOOTER_WIDGET,
  ],
  // 利用者がパーツポジションで並べ替え・隠せるスロット
  slots: [
    { id: CONTENT_AREAS, title: kit.message("User panel buttons"), arrange: "both" },
    { id: SIDE_COLUMN, title: kit.message("Control center side column"), arrange: "both" },
  ],
  dialogViews: {
    [WORKROOM_LEAVE_DIALOG.id]: WorkroomLeaveDialog,
    [REFRESH_ASK_DIALOG.id]: RefreshAskDialog,
    [ADMIN_SET_DIALOG.id]: AdminSetDialog,
    [SESSION_NAME_DIALOG.id]: SessionNameDialog,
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
    "@matomezu/control-center:side-column": {
      picked: Picked | typeof NO_STATE
      hidden: boolean
    } // サイドカラム（選んでいる物〈選んでいなければ NO_STATE〉と、狭い窓で自分が隠れているかを受け取る。隠れている間に押せなくするのはコントロールセンターがする）
    "@matomezu/control-center:picked-detail": { id: string; summary: boolean } // フッタフレームのワークルームの詳しい所（選んでいる物の種類を名乗る 1 つだけ。そのレコードの id を受け取る）
    "@matomezu/control-center:projects": Record<string, never> // プロジェクトの画面の上の領域（何も受け取らない）
    "@matomezu/control-center:content-areas": Record<string, never> // 利用者パネルのボタンの並び（画面を出す物・ダイアログを開く物・左サイドパネルを開け閉めする物。何も受け取らない。画面は出している 1 つのほかは描いたまま隠す）
    "@matomezu/control-center:footer-frames": Record<string, never> // フッタフレームの中身（何も受け取らない。出している画面が名指す 1 つを描く）
    "@matomezu/control-center:workroom-columns": { workroom: string } // ワークルームの枠の、情報の列の右に並べる列（選んでいるワークルームの id を受け取る）
    "@matomezu/control-center:workroom-row-line": { workroom: string; admin: boolean; occupancy: RowOccupancy } // 参加者の一覧の、参加済みと空室（と様子の分からない）行の名前の下（その行のワークルームの id と、管理者か・人がいるか（participants/rows.ts の RowOccupancy）を受け取る。行は何行でもよい。中のボタンは押しを受け、ほかの所の押しは下の、行を選ぶボタンへ通る）
  }
  interface WidgetTable {
    "@matomezu/control-center:screen": typeof CONTROL_CENTER_SCREEN_WIDGET
    "@matomezu/control-center:user-panel": typeof USER_PANEL_WIDGET
    "@matomezu/control-center:participant-list": typeof PARTICIPANT_LIST_WIDGET
    "@matomezu/control-center:wide-search-tile": typeof WIDE_SEARCH_TILE_WIDGET
    "@matomezu/control-center:projects-area": typeof PROJECTS_AREA_WIDGET
    "@matomezu/control-center:library-area": typeof LIBRARY_AREA_WIDGET
    "@matomezu/control-center:developer-log-area": typeof DEVELOPER_LOG_AREA_WIDGET
    "@matomezu/control-center:mailbox-area": typeof MAILBOX_AREA_WIDGET
    "@matomezu/control-center:workroom-footer": typeof WORKROOM_FOOTER_WIDGET
  }
  interface WidgetExtras {
    "@matomezu/control-center:narrow-with-participants"?: true // スロット side-column に置く物のうち、狭い窓で［参加者］のボタンで出す物
    "@matomezu/control-center:content-area-tile"?: ContentAreaTile // スロット content-areas に置く物（ContentAreaTile）
  }
}
