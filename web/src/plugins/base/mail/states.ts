// 郵便のプラグイン状態の宣言: 行き先を開いた郵便の行き先の物（鳥を連れてきている間だけ持つ）と、郵便箱の画面の選んでいる郵便・一覧に見せる郵便・タブ
import { kit } from "../kit"
import { FIRST_TAB, type MailboxTab } from "./inbox"

export interface BirdVisit {
  mail: string // 行き先を開いた郵便の id
  seq: number // 開いた回ごとに増える番号（同じ郵便をもう一度開いたら、鳥を連れてき直す）
  book: string // 開いたステージエントリの id
  page: string | null
  ids: readonly string[] // 空なら、物でなくページ（鳥は紙に来る）
}

export const MAIL_BIRD_VISIT = kit.definePluginStateOf<BirdVisit>()({ id: "mail-bird-visit", scope: "stage" })

// 郵便箱の画面で選んでいる郵便の id（送信箱のタブではレターの id。郵便箱の画面を描くスクリーン 1 枚ごと。読み直すと消える。値が無い・今のタブに無い・消えた郵便なら、選んでいないのと同じ）
export const MAILBOX_PICKED = kit.definePluginStateOf<string>()({ id: "mailbox-picked", scope: "screen" })

// 郵便箱の画面の一覧に見せる郵便の id: 郵便を選ぶ操作（しおり・行の移動など）が、選ぶのと一緒に入れる。
// 郵便箱の画面が、その郵便を含む範囲を出して消す（選んだままの郵便の並びがずれただけでは、範囲を移さない）
export const MAILBOX_REVEAL = kit.definePluginStateOf<string>()({ id: "mailbox-reveal", scope: "screen" })

// 郵便箱の画面のタブ（受信トレイの区分か送信箱。スクリーン 1 枚ごと。読み直すと消える。値が無ければ AI の区分）
export const MAILBOX_TAB = kit.definePluginStateOf<MailboxTab>()({
  id: "mailbox-tab",
  scope: "screen",
  default: FIRST_TAB,
})

export const MAIL_STATES = [MAIL_BIRD_VISIT, MAILBOX_PICKED, MAILBOX_REVEAL, MAILBOX_TAB] as const
