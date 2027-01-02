// 参加者の見た目: 参加要求のしおり（スロット bookmarks に置く）と見張り（根に置く）、参加要求のダイアログ、受け入れのダイアログ、ようこそのダイアログ、
// 承認待ちの AI 間メッセージの吹き出し（参加者リストが置く）と確認のダイアログ、許可の問いの吹き出し（鳥を描く所が置く）としおりとダイアログ
import { defineWidget } from "../../../ui/layout"
import { defineBookmarks } from "../bookmarks/ui"
import { kit } from "../kit"
import { AiJoinGuideDialog } from "./AiJoinGuideDialog"
import {
  AI_JOIN_GUIDE_DIALOG,
  JOIN_REQUEST_DIALOG,
  PARTICIPANT_JOIN_DIALOG,
  PARTICIPANT_WELCOME_DIALOG,
  PARTICIPANT_WELCOME_EXTRAS,
  PENDING_MESSAGE_DIALOG,
  PERMISSION_ASK_DIALOG,
  TOOL_DENIED_DIALOG,
} from "./dialogs"
import { ParticipantJoinDialog } from "./JoinDialog"
import { JoinRequestBookmarks } from "./JoinRequestBookmarks"
import { JoinRequestDialog } from "./JoinRequestDialog"
import { JoinRequestWatch } from "./JoinRequestWatch"
import { PendingMessageDialog } from "./PendingMessageDialog"
import { PermissionAskDialog } from "./PermissionAskDialog"
import { PermissionBookmarks } from "./PermissionBookmarks"
import { ToolDeniedBookmarks } from "./ToolDeniedBookmarks"
import { ToolDeniedDialog } from "./ToolDeniedDialog"
import { ParticipantWelcomeDialog } from "./WelcomeDialog"

export { WORKER_BIRDS } from "./WorkerBirds"

export const JOIN_REQUEST_BOOKMARKS = defineBookmarks({
  id: kit.name("join-request-bookmarks"),
  view: JoinRequestBookmarks,
})

export const PERMISSION_BOOKMARKS = defineBookmarks({
  id: kit.name("permission-bookmarks"),
  view: PermissionBookmarks,
})

export const TOOL_DENIED_BOOKMARKS = defineBookmarks({
  id: kit.name("tool-denied-bookmarks"),
  view: ToolDeniedBookmarks,
})

export const JOIN_REQUEST_WATCH = defineWidget({
  id: kit.name("join-request-watch"),
  slots: ["root"],
  view: JoinRequestWatch,
})

export const PARTICIPANT_DIALOG_VIEWS = {
  [AI_JOIN_GUIDE_DIALOG.id]: AiJoinGuideDialog,
  [JOIN_REQUEST_DIALOG.id]: JoinRequestDialog,
  [PARTICIPANT_JOIN_DIALOG.id]: ParticipantJoinDialog,
  [PARTICIPANT_WELCOME_DIALOG.id]: ParticipantWelcomeDialog,
  [PENDING_MESSAGE_DIALOG.id]: PendingMessageDialog,
  [PERMISSION_ASK_DIALOG.id]: PermissionAskDialog,
  [TOOL_DENIED_DIALOG.id]: ToolDeniedDialog,
}

// 参加者のダイアログのビューが描くスロット（ようこそのダイアログのスロット participant-welcome-extras）
export const PARTICIPANT_DIALOG_SLOTS = { [PARTICIPANT_WELCOME_DIALOG.id]: [PARTICIPANT_WELCOME_EXTRAS] }

export { AdminCrown, CrownIcon } from "./AdminCrown"
export { BirdFaceView } from "./BirdFaceView"
export { BirdKindPicks } from "./BirdKindPicks"
export { BirdPalettePicks } from "./BirdPalettePicks"
export {
  useAdminBook,
  useAliveNow,
  useAskRefresh,
  useContextGauge,
  useSheetQuestions,
  useStalledMinutes,
  useWorkerBook,
  useWorkerBookAsks,
  useWorkingUnreached,
  useWorkroomActions,
  useWorkroomRows,
  useWorkroomWorkerBook,
  type WorkroomActions,
} from "./hooks"
export { OwnBookContentsView } from "./OwnBookContentsView"
export { PendingBalloon } from "./PendingBalloon"
export { PermissionBalloon } from "./PermissionBalloon"
export { WorkerBookPages } from "./WorkerBookPages"
