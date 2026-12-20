// ワンタッチ操作: レコードの種類が、そのレコードの伝言のスタンド（鳥ツールで開く）に出すボタンを名乗る、拡張ポイントに書き足したメソッド（base は並べて押すだけで、ボタンの中身を知らない）。
// 管理者経由のスタンドのタブのボタンは、押すと文言に本文と画像を添えて管理者に伝える。個別指示のタブのボタンは、押すとそのアクションを利用者として行う
// （送り先によらない物と、選んだワークルームへの物）。押せるかは base が認可で問い、押せない物は理由を添えて薄く出す

import type { ActionId } from "../../../core/catalog"
import type { MessageKey } from "../../../core/i18n/messages"
import type { RecordReader } from "../../../core/record-source"

declare module "../../../core/catalog" {
  interface SubjectExtras {
    // レコード record に新しく書く伝言の、初めの送り先のワークルームの id（決まっていなければ undefined）
    noteRecipient?(record: unknown): string | undefined
    // レコード record の伝言のスタンドのワンタッチ操作。read はレコードの読み口で、読めるのは quickActionsReads に書いた種類だけ
    quickActions?(record: unknown, read: RecordReader): QuickActions
    // quickActions が読む種類
    quickActionsReads?: readonly SubjectId[]
  }
}

export interface QuickActions {
  // 管理者経由のタブのボタン（押すと、文言に本文と画像を添えて管理者に伝える）
  admin: readonly QuickNote[]
  // 個別指示のタブの、送り先によらないボタン
  record: readonly QuickPerform[]
  // 個別指示のタブの、選んだワークルーム workroom へのボタン
  workroom(workroom: string): readonly QuickPerform[]
  // 個別指示のタブの送り先の行に、名前に添えるレコードから見た役（チケットの担当など。無ければ undefined）
  role(workroom: string): MessageKey | undefined
}

// hands は、押すとレコードの作業を AI に渡すボタン（使い方のツアーが、作業を渡す所として指す）
interface QuickNote {
  label: MessageKey
  hands?: true
}

// 個別指示のボタン: 押すとアクション action を args で、当てたレコードに行う。choose があれば、押すと選ぶ所を出し、選んだ物の args で行う。
// hands は、押すとレコードの作業を送り先の AI に渡すボタン（使い方のツアーが指す）。
// refused（その種類が知る理由。認可で断られる物は base が問う）があれば、押せずにその理由を出す
export type QuickPerform = {
  label: MessageKey
  action: ActionId
  refused?: MessageKey
  hands?: true
} & ({ args: unknown } | { choose: QuickChoose })

interface QuickChoose {
  title: MessageKey
  options: readonly { label: string | { message: MessageKey }; args: unknown }[]
}

// 名乗らない種類・レコードでない物の、ボタンの無い物
export const NO_QUICK_ACTIONS: QuickActions = { admin: [], record: [], workroom: () => [], role: () => undefined }
