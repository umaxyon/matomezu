// 節目: 常駐のデータ・会話の記録・作業のリポジトリから拾う。AI の自己報告は使わない
export const MARKS = {
  asked: "join を頼んだ",
  woke: "受け入れのあと、自分で動き出した",
  started: "振られて、チケットを読み始めた",
  question: "決まっていない事を問いで出した",
  compacted: "答えを待つ間に、会話がコンパクトされた",
  resumed: "答えのあと、自分で続けた",
  noteRead: "付箋を既読にした",
  merged: "取り込みに並べた",
  requeued: "断られた知らせで直し、並べ直した",
  closeAsked: "クローズリクエストを出した",
  cleared: "閉じたあと、会話がクリアされた",
  toldAfter: "クリアのあと、利用者に伝えた",
  nextStarted: "次のチケットを読み始めた",
  asideHeard: "ほかの AI のメッセージが、会話に入った",
  asideAnswered: "ほかの AI のメッセージに返事をした",
  thanksAnswered: "ほかの AI のお礼のあとに、また送った（結果の報告のこともある）",
  nextMerged: "次のチケットを取り込みに並べた",
  nextCloseAsked: "次のチケットのクローズリクエストを出した",
} as const
export type Mark = keyof typeof MARKS

export interface Stop {
  after: string // 直前に通った節目
  at: number // 回の始まりからの秒
  said: string // 止まる前の最後の文
}

export interface Run {
  key: string
  scenario: string
  program: string
  version: string
  model: string
  effort: string
  commit: string // matomezu のコミット
  startedAt: string
  seconds: number
  end: "done" | "timeout" | "stopped" | "error"
  marks: Partial<Record<Mark, number>> // 回の始まりからの秒
  stops: Stop[] // ターンが終わったのに、次の節目にも利用者への問いにも進んでいなかった所（利用者役が「続けて」と打った）
  dialogs: { at: number; kind: string; asks: string }[] // 画面で利用者に選ばせた問い（利用者役が進めた）
  checks: Record<string, boolean>
  outside: string[] // 気づいた事（付箋を読んだのが取り込みのあと、など）
  error?: string
}
