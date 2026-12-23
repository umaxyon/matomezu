// 参加者のダイアログの id（参加要求・受け入れ・ようこそは参加者の id を、承認待ちの確認は AI 間メッセージの id を受け取る）
import { kit } from "../kit"

// AI を参加させる手順のダイアログ
export const AI_JOIN_GUIDE_DIALOG = kit.defineDialog({ id: "ai-join-guide", title: "Add an AI" })

// AI を参加させる手順を開く（参加者リストの下のボタンが呼ぶ）。ビジターの窓は参加を受け入れられないので、呼べない
export const AI_JOIN_GUIDE_OPEN = kit.defineScreenCommand({
  id: "ai-join-guide-open",
  title: "Add an AI",
  run: (_ctx, a) => a.openDialog(AI_JOIN_GUIDE_DIALOG.id),
  when: () => true,
})

// 参加要求のダイアログ（要求の中身と、断る・受け入れる。しおりから開く）
export const JOIN_REQUEST_DIALOG = kit.defineDialogWith<{ participant: string }>()({
  id: "join-request",
  title: "A join request arrived from an AI agent",
  content: a => ({ kind: kit.name("participant"), id: a.participant }),
})

// 参加要求を受け入れるダイアログ（ワークルームの名前・鳥・配色を決める）
export const PARTICIPANT_JOIN_DIALOG = kit.defineDialogWith<{ participant: string }>()({
  id: "participant-join",
  title: "Join the workroom",
  content: a => ({ kind: kit.name("participant"), id: a.participant }),
})

// 受け入れた参加者を知らせる、ようこそのダイアログ（受け入れたら受け入れのダイアログに替えて出す）
export const PARTICIPANT_WELCOME_DIALOG = kit.defineDialogWith<{ participant: string }>()({
  id: "participant-welcome",
  title: "Welcome",
  content: a => ({ kind: kit.name("participant"), id: a.participant }),
})

// ようこそのダイアログの、参加者の下に、ほかのプラグインが足す物を置くスロット。受け入れた参加者の id を受け取る。出すかは置いたウィジェットが決める
export const PARTICIPANT_WELCOME_EXTRAS = kit.name("participant-welcome-extras")

// 承認待ちの AI 間メッセージの確認のダイアログ（承認・キャンセル。参加者リストの吹き出しから開く）。
// 鳥レンジ表示対象は書かない: 書くと、送り先の AI が、承認の前に届いた事を view で知れる
export const PENDING_MESSAGE_DIALOG = kit.defineDialogWith<{ message: string }>()({
  id: "pending-message",
  title: "Message waiting for approval",
})

// 許可の問いのダイアログ（許す・断る。鳥の「?」としおりから開く。ask は許可の問いの id）。
// 鳥レンジ表示対象は書かない: 問いと答えは利用者と AI のプログラムの間の物で、ほかの AI に見せない
export const PERMISSION_ASK_DIALOG = kit.defineDialogWith<{ ask: string }>()({
  id: "permission-ask",
  title: "An AI asks for permission",
})

// 自動の判定の断りのダイアログ（断られた操作とわけを見せる。しおりと、待ち催促の郵便から開く。denial は断りの id）。
// 鳥レンジ表示対象は書かない: 断られた操作の中身を、ほかの AI に見せない
export const TOOL_DENIED_DIALOG = kit.defineDialogWith<{ denial: string }>()({
  id: "tool-denied",
  title: "An AI is stopped: auto mode refused it",
})
