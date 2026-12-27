// サーバーのプラグイン（index.ts）と TUI のプラグイン（tui.ts）が共に使う名前

// 利用者に見せる文を TUI に届ける、opencode のプラグインの RPC の id と、その知らせの名前（知らせの種類は rpc.<id>.<名前>）
export const RPC_ID = "matomezu"
export const MESSAGE_EVENT = "message"

// 利用者に見せる文の知らせの中身: どの会話の文か
export type MessageData = { sessionID: string; message: string }

// TUI がサーバーのプラグインに渡す RPC のメソッドの名前（replaced.ts）: 会話を離れて空の画面へ移った・離れたあとに会話を開いた
export const LEFT_METHOD = "left"
export const ARRIVED_METHOD = "arrived"

// 会話を離れた知らせの中身: どの TUI（TUI ごとの id）が、どの会話を離れたか
export type LeftData = { tui: string; from: string }

// 離れたあとに会話を開いた知らせの中身: どの TUI が、離れた会話 from のあとに、どの会話を開いたか
export type ArrivedData = { tui: string; sessionID: string; from: string }

// TUI が、出している会話をサーバーのプラグインに知らせ直す RPC のメソッドの名前（offscreen.ts）と、その中身: どの会話を出しているか
export const SHOWN_METHOD = "shown"
export type ShownData = { sessionID: string }

// 画面（TUI かデスクトップ版のタブ）が、今クリアを引き受けられる会話をサーバーのプラグインに知らせ直す RPC のメソッドの名前（clearable.ts）と、その中身
export const CLEARABLE_METHOD = "clearable"
export type ClearableData = { sessions: readonly string[] }

// 会話のクリアの知らせ。本文は最初に引き受けた画面だけに返す。MOVED_EVENT は、参加が新しい会話へ移った知らせ
export const CLEAR_EVENT = "clear"
export const MOVED_EVENT = "moved"
export const CLAIM_METHOD = "claimClear"
export const FAILED_METHOD = "clearFailed"
export const SUCCEEDED = "session.execution.succeeded"
export const EXECUTION_ENDED = new Set([SUCCEEDED, "session.execution.failed", "session.execution.interrupted"])
export type ClearData = { sessionID: string; request: string }
