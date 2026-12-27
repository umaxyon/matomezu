// コントロールセンター: ブックの一覧・利用者の設定・対象の定義の種類（郵便・参加者リストなどのレコード）を変えるアクションを許す。
// コントロールセンターはビルトインプラグインだけが持つ（追加プラグインが持つと E311）
import { z } from "zod"
import type { SubjectId } from "../../plugin-api"
import { TOOLS_ON_CONTROL_CENTER } from "../../plugin-api"
import { kit } from "./kit"
import { LIBRARY_AREA, MAILBOX_AREA, PROJECTS_AREA } from "./slots"

export const CONTROL_CENTER = kit.defineControlCenter({
  id: "control-center",
  actions: [
    "@matomezu/manual:manual-distribute",
    "@matomezu/base:book-create",
    "@matomezu/base:page-tour-book-make",
    "@matomezu/base:folder-create",
    "@matomezu/base:entry-move",
    "@matomezu/base:entry-move-over",
    "@matomezu/base:entry-rename",
    "@matomezu/base:entry-lock",
    "@matomezu/base:entry-unlock",
    "@matomezu/base:entry-duplicate",
    "@matomezu/base:mail-attachment-place",
    "@matomezu/base:entry-remove",
    "@matomezu/base:library-reference-add",
    "@matomezu/base:library-reference-remove",
    "@matomezu/favorites:favorite-add",
    "@matomezu/favorites:favorite-remove",
    "@matomezu/model-trial:trial-start",
    "@matomezu/model-trial:trial-step",
    "@matomezu/model-trial:trial-reply",
    "@matomezu/model-trial:workflow-step",
    "@matomezu/model-trial:trial-end",
    "@matomezu/base:print-preview-update",
    "@matomezu/base:page-create",
    "@matomezu/base:page-create-over",
    "@matomezu/base:example-copy",
    "@matomezu/base:worker-page-add",
    "@matomezu/question:question-ask",
    "@matomezu/base:answer-sheet-settle",
    "@matomezu/base:tour-answer-sheet-submit",
    "@matomezu/question:tour-question-make",
    "@matomezu/taskboard:release-note-write",
    "@matomezu/workroom-note:note-line-add",
    "@matomezu/workroom-note:note-line-update",
    "@matomezu/workroom-note:note-line-remove",
    "@matomezu/project-glossary:glossary-switch",
    "@matomezu/project-glossary:glossary-clear",
    "@matomezu/project-glossary:term-propose",
    "@matomezu/project-glossary:term-answer",
    "@matomezu/project-glossary:term-adopt",
    "@matomezu/project-glossary:term-adopt-all",
    "@matomezu/project-glossary:term-proposals-opened",
    "@matomezu/workflow:workflow-save",
    "@matomezu/workflow:workflow-import",
    "@matomezu/workflow:workflow-copy",
    "@matomezu/workflow:workflow-send",
    "@matomezu/workflow:workflow-read",
    "@matomezu/base:refresh-request",
    "@matomezu/base:wait-allow",
    "@matomezu/base:entry-trash",
    "@matomezu/base:entry-restore",
    "@matomezu/base:entry-purge",
    "@matomezu/base:trash-empty",
    "@matomezu/base:history-revert",
    "@matomezu/base:library-revert",
    "@matomezu/base:settings-set",
  ],
  subjects: "all",
})

// コントロールセンターのコンテンツエリアに出す画面（画面の場所に入れるプラグイン状態。コントロールセンターのスクリーン 1 枚ごとの値で、変えるたびにブラウザの履歴に積む）。
// 値は、スロット content-areas に置いた画面のウィジェットの id。値が無いか、その画面が置かれていなければ、プロジェクトの画面を出す
export const CONTENT_AREA = kit.definePluginState({
  id: "content-area",
  scope: "screen",
  schema: z.string().min(1),
  address: "push",
  default: PROJECTS_AREA,
})

// コントロールセンターのスクリーン: 窓を開いたときから開いている、利用者に 1 つの入口。渡す値は無い
export const CONTROL_CENTER_SCREEN = kit.defineScreen({
  shownToVisitors: true,
  id: "screen",
  title: "Control center",
  props: z.strictObject({}),
  atStart: true,
  wideSearchToggle: true,
  // 選ぶ道具と鳥ツール（チケットカード・郵便箱の行などに鳥ツールで伝言を付ける。伝言はその物のレコードに付く）。
  // どの画面を出していても道具を使い、使えるかはコントロールセンターで問う。道具の切り替えを出すのはプロジェクトの画面の間だけで、
  // ほかの画面では右プレスメニューから選ぶ（UserPanel.tsx）
  tools: "@matomezu/base:select-bird",
  // 道具を使わない所から開いたダイアログは、コントロールセンターの道具を使う
  dialogTools: true,
  toolsOn: () => TOOLS_ON_CONTROL_CENTER,
  // 書庫の画面を出している間だけ、base の書庫（LibraryView）を見せている（プロジェクトの画面の間は、描いたまま隠している）
  libraryAppearances: ["@matomezu/base:library"],
  shownLibraryAppearances: read => (read(CONTENT_AREA) === LIBRARY_AREA ? ["@matomezu/base:library"] : []),
  // 郵便箱と書庫は、コンテンツエリアの画面に出す（しおりや読めない物の知らせの［見る］を押せば、郵便箱・書庫のスクリーンを開かずに、ここに替える）。
  // プロジェクトの画面（スクリーンの定義が無い）は、ツアースポットが見せる画面として名乗る（開くコマンドとは結ばない）
  viewsInside: {
    "@matomezu/base:mailbox-screen": { state: CONTENT_AREA.id, value: MAILBOX_AREA, away: PROJECTS_AREA },
    "@matomezu/base:library-screen": { state: CONTENT_AREA.id, value: LIBRARY_AREA },
    [PROJECTS_AREA]: { state: CONTENT_AREA.id, value: PROJECTS_AREA },
  },
})

// 選んでいる物（画面の場所に入れるプラグイン状態。スクリーン 1 枚ごとの値で、履歴には積まない）: 種類の id（kind）とレコードの id。どれか 1 つだけを選ぶ。
// ワークルーム（base の workroom）はフッタフレームのワークルームの詳しい所にコントロールセンターが描き、ほかの種類はスロット picked-detail のその種類の物が描く。
// ほかのプラグインは、宣言の id で書く（ほかのホストの行など）。選んだ物が無くなれば、選んでいないのと同じ
// フッタフレームのワークルームの詳しい所にコントロールセンターが描く種類（base の物。別のプラグインの定義は id で選ぶ）
export const WORKROOM_SUBJECT = "@matomezu/base:workroom" satisfies SubjectId
const PICKED_SCHEMA = z.object({ kind: z.string().min(1), id: z.string().min(1) })
export type Picked = z.infer<typeof PICKED_SCHEMA>
export const PICKED = kit.definePluginState({
  id: "picked",
  scope: "screen",
  schema: PICKED_SCHEMA,
  address: "replace",
})

// 書庫の画面を最大化しているか（スクリーン 1 枚ごとの状態。読み直すと消える）
export const LIBRARY_MAXIMIZED = kit.definePluginStateOf<boolean>()({
  id: "library-maximized",
  scope: "screen",
  default: false,
})

// 郵便箱の画面を最大化しているか（スクリーン 1 枚ごとの状態。読み直すと消える）
export const MAILBOX_MAXIMIZED = kit.definePluginStateOf<boolean>()({
  id: "mailbox-maximized",
  scope: "screen",
  default: false,
})

// 実行ログの画面を最大化しているか
export const DEVELOPER_LOG_MAXIMIZED = kit.definePluginStateOf<boolean>()({
  id: "developer-log-maximized",
  scope: "screen",
  default: false,
})

// 退室の確認のダイアログ（「部屋を出る」・「部屋を削除する」）。退室するワークルームの id を受け取る
export const WORKROOM_LEAVE_DIALOG = kit.defineDialogWith<{ workroom: string }>()({
  id: "workroom-leave",
  title: "Leave the workroom",
  content: a => ({ kind: WORKROOM_SUBJECT, id: a.workroom }),
})

// 王冠を押したときの、管理者を付け替える・置かないようにする確認のダイアログ。押した王冠のワークルームの id を受け取る
export const ADMIN_SET_DIALOG = kit.defineDialogWith<{ workroom: string }>()({
  id: "admin-set",
  title: "Change administrator",
  content: a => ({ kind: WORKROOM_SUBJECT, id: a.workroom }),
})

// ワークルームごとに会話名の上書きを選ぶ
export const SESSION_NAME_DIALOG = kit.defineDialogWith<{ workroom: string }>()({
  id: "session-name",
  title: "Session name",
  content: a => ({ kind: WORKROOM_SUBJECT, id: a.workroom }),
})

// 参加者リストの鳥を押したときの、鳥の配色を変えるダイアログ。押した鳥のワークルームの id を受け取る
export const WORKROOM_PALETTE_DIALOG = kit.defineDialogWith<{ workroom: string }>()({
  id: "workroom-palette",
  title: "Change the bird palette",
  content: a => ({ kind: WORKROOM_SUBJECT, id: a.workroom }),
})

// ノートを直してコンテキストを減らす（会話のクリアか会話のコンパクト）よう AI に頼む確認のダイアログ。送る先のワークルームの id と、そこに入っている参加者の id を受け取る
export const REFRESH_ASK_DIALOG = kit.defineDialogWith<{ workroom: string; participant: string }>()({
  id: "refresh-ask",
  title: "Send the instruction to reduce the context?",
  content: a => ({ kind: WORKROOM_SUBJECT, id: a.workroom }),
})
