// matomezu ペイロード: レコードが対象のアクションが送る 1 通の、送り先・中身・届けられないときの扱いと、レシーバーが受ける 1 通と届かなかった結果の形

import { z } from "zod"

// ワークルームの送り先: 名前が workroom のワークルームの AI。
// participant（参加者の id）を書けば、その参加者が今そのワークルームに入っているときだけ届く（入れ替わった別の AI には届かない）
export interface WorkroomDestination {
  workroom: string
  participant?: string
}

// レシーバーの送り先: レシーバーのアクション receiver（定義に receives を書いた、レコードが対象のアクションの id）を、レコード on に行う。on を省けば、レコードを作る形で行う
export interface ReceiverDestination {
  receiver: string
  on?: string
}

// 送り先のホスト: hostId はペアリングしたホストの id（画面の usePairedHosts で選ぶ。ペアリングしたホストが行うレシーバーは書けず、届いた 1 通の送り手のホストへは ctx.received.from.hostId を残して、このホストの利用者か AI のアクションで送る）。
// hostId の代わりに、host にそのホストエイリアス（AI が send_message の host に書く物）も書ける（常駐が書き込みのときに id に引き、引けなければ、届かなかった結果の先を書いていてもアクションバルクを断る）。
// どちらも省けばこのホスト
type AtHost = { hostId?: string; host?: never } | { host?: string; hostId?: never }

// このホストの送り先（ほかのホストを書かない）
type AtThisHost = { hostId?: undefined; host?: undefined }

// matomezu ペイロードの送り先: どこかのホストの、ワークルームか、レシーバー
export type Destination = (WorkroomDestination | ReceiverDestination) & AtHost

// 送り先に届けられないときの扱い: refuse はアクションバルクごと断り、skip はその 1 通を送らないだけにする（送らなかったことは返さない）。
// report は、送らずに、送らなかった事を、行った AI へのアクションの結果の知らせ（notice）に載せる（AI でない者が行ったときは skip と同じ）。
// このホストの中の送り先にだけ書ける（ほかのホストに届いたかは、バルクを書いたあとに分かるので）
export const NO_RECIPIENTS = ["refuse", "skip", "report"] as const
export type NoRecipient = (typeof NO_RECIPIENTS)[number]

// 届けられないときに、バルクを止めるか（noRecipient）、送ったあとで届かなかった結果の先に知らせるか（undelivered。id が要る）。どちらか一方だけ書ける。
// ほかのホストの送り先には noRecipient を書けず、undelivered を書かなければ、届かなくても届かなかった結果の先を行わない（送り手が AI なら、その AI に知らせる）
type WhenUndelivered<To> =
  | { to: To & AtThisHost; noRecipient?: NoRecipient; undelivered?: never }
  | { to: To & AtHost; noRecipient?: never; undelivered?: never }
  | { to: To & AtHost; noRecipient?: never; undelivered: ReceiverDestination }

// レコードが対象のアクションが送る matomezu ペイロード 1 通。送り手はアクターで、ここには書かない。
// 返せるのは、アクターが利用者か、ワークルームに入っている AI か、レシーバーを行うペアリングしたホストのときだけ（ペアリングしたホストの送り手は受けた 1 通の送り手）。常駐は、アクションバルクが通ったときだけ送る。
// 利用者が画面で行ったアクションが送った物には、利用者の頼みの印が付く（常駐が利用者として行うアクションは送れない）。
// 届けられないとき（ワークルーム宛てなら、参加の確定したほかの参加者がいない・AI ラリーの上限を超える。レシーバー宛てなら、段数の上限を超える）、
// noRecipient が refuse（省いたとき）ならバルクごと断り（no-recipient・rally-limit・hop-limit）、skip ならその 1 通を送らないだけにし、report なら送らずに結果の知らせに載せる。
// undelivered を書いた 1 通は、バルクを止めずに送り、届かなかったら（このホストで届けられない・ほかのホストが受けない・つながらない・答えが無い・
// ワークルーム宛てなら承認待ちのまま終わった・AI が受け取る前に捨てた）、そのレシーバー（receives が "undelivered"）に届かなかった結果（Undelivered）を送り手と同じ者で行う
export type Payload = WorkroomPayload | ReceiverPayload

// ワークルームの AI への 1 通: 文 text（AI に見せる英語。利用者の言語に合わせない）。
// replyReceiver を書けば、受けた AI は send_message の replyTo でこの 1 通に 1 回だけリプライでき、リプライはそのレシーバーに届く（リプライを受けるのは、送ったこのホスト）。
// id は封筒の id（run が ctx.newId で振る）で、undelivered を書くなら要る（届かなかった結果に載る）
export type WorkroomPayload = WhenUndelivered<WorkroomDestination> & {
  id?: string
  text: string
  replyReceiver?: ReceiverDestination
}

// レシーバーへの 1 通: 引数 args（レシーバーの args の形で確かめる）。id は封筒の id（run が ctx.newId で振る。届いたか分からない 1 通を、送り先も中身も変えずに送り直すときだけ、前の id。届かなかった結果とレシーバーの ctx.received に載る）。
// assets は添えるアセットの id（PAYLOAD_ASSETS_MAX まで）: ほかのホストへ送るなら、受けるホストがレシーバーを行う前にこのホストから取る（取れなければ届かなかった 1 通）。
// レシーバーが断ったときも、届かなかった 1 通になる
export type ReceiverPayload = WhenUndelivered<ReceiverDestination> & {
  id: string
  args: unknown
  assets?: readonly string[]
  // 添える運搬ファイルの id（carryFiles に "sends" を書いた、ビルトインプラグインのアクションだけ）: assets と同じに、受けるホストがレシーバーを行う前に、中の物が指すアセットごと取る
  carryFile?: string
}

// レシーバーへの 1 通が添えられるアセットの数の上限（常駐の封筒の上限と同じ）
export const PAYLOAD_ASSETS_MAX = 10

export const isReceiverPayload = (p: Payload): p is ReceiverPayload => "receiver" in p.to

// ほかのホストの送り先か（hostId か host を書いた物）
export const isOtherHostPayload = (p: Payload): boolean => p.to.hostId !== undefined || p.to.host !== undefined

// レシーバーが受けた 1 通の、送り手（利用者か、ワークルームの AI〈ワークルームの名前〉か、常駐〈届かなかった結果。いつもこのホストの常駐〉）。
// hostId は、ほかのホストから届いた物だけが持つ、そのペアリングしたホストの id（そのホストへ返すには、レシーバーが hostId をレコードに残し、このホストの利用者か AI のアクションで送る）
export type PayloadSender =
  | { kind: "user"; hostId?: string }
  | { kind: "ai"; workroom: string; hostId?: string }
  | { kind: "matomezu" }

// レシーバーの run が受ける、届いた 1 通: 封筒の id・送り手・リプライなら返した元の封筒の id・送ったプラグイン（そのレシーバーを名指した 1 通を返したアクションのプラグインの id）
export interface Received {
  envelope: string
  from: PayloadSender
  inReplyTo?: string
  plugin: string
}

// 行ったバルクが送る matomezu ペイロード 1 通: run が返した物に、それを返したアクションのプラグインの id を core が添える（常駐が封筒に載せ、受けるレシーバーの Received.plugin になる）
export type SentPayload = Payload & { readonly plugin: string }

// 届かなかった結果（receives が "undelivered" のレシーバーの引数）: 届かなかった封筒の id・送り先のホスト id（別ホストのみ）・理由・AI への説明
export const UNDELIVERED_ARGS = z.object({
  envelope: z.string(),
  hostId: z.string().optional(),
  reason: z.string(),
  detail: z.string().optional(),
})
export type Undelivered = z.infer<typeof UNDELIVERED_ARGS>

// レシーバーの印: messages は matomezu ペイロードと AI のリプライを受け、undelivered は届かなかった結果を受ける
export type Receives = "messages" | "undelivered"

// レシーバーに送ってよいプラグイン: own は同じプラグインだけ、プラグインの id の並びは、その並びと同じプラグイン、any はどのプラグインでも。
// 送ったプラグインは、そのレシーバーを名指した 1 通（送り先・リプライを受けるレシーバー・届かなかった結果の先）を返したアクションのプラグイン。
// ほかのホストから届いた物は、さらに利用者がそのホストからのレシーバー宛ての 1 通を受ける（receiverPayloads）にしたときだけ届く
export type ReceivesFrom = "own" | readonly string[] | "any"
