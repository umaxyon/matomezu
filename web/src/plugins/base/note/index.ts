// 伝言: 利用者がブックの物に付けて AI に伝える文の、アノテーションの種類（core/def/annotation.ts）。付ける・変える・消すのは利用者だけ（userOnly）で、AI は読んだと知らせるだけ。
// 返事は書かない。文の無い印はマーク（mark/）。
// AI が読んだかは readAt（AI が読んだ時点）で持ち、利用者が文か付ける先を変えると未読に戻る。
// 読んだら消す伝言（removeOnRead）は、読まれた時点で期限が来て消える。ほかは、読まれたあと利用者トリガートークがあると会話の時点 talkedAt を持ち、
// そこから伝言期限（利用者の設定 note-expiry）が過ぎると消える。
// ロック中のブックにも付けられる（ロックはアノテーションを止めない）

export { NOTE_ADD, NOTE_READ, NOTE_REMOVE, NOTE_TALKED, NOTE_UPDATE } from "./actions"
export { NOTE_EXPIRY } from "./expiry"
export { NOTE } from "./note"
export { NO_RECIPIENT, NOTE_LAST_RECIPIENT, NOTE_STAND, shownRecipient, shownTab } from "./note-stand"
export type { QuickActions, QuickPerform } from "./quick-actions"
export { RECIPIENT_PRESENT } from "./recipient-present"
export type { NoteRequestChoice, NoteRequestOffer } from "./request"
export { NOTE_KEYS, NOTE_SEND, NOTE_TEXT_KEY_SCOPE, noteSendOf, quickLabelOver } from "./send"
export { BIRD_TOOL, NOTE_OPEN, TELL_AI, tellArgOf } from "./tell"
