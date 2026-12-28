// 対象の定義: プラグインが足す、アクションの対象の種類。この種類のデータは「レコード」で、1 件が 1 つのまとまり（id を持つ）。
// core は中を読まず、種類ごとにレコードを入れ物として持つ。確かめは record の形（Zod）1 つ。レコードは 1 件ずつ版を持って保存される（ブックと同じ）。
// アクションは target に種類の id を書き、on の record で 1 件を指して行う（指さなければ新しいレコードを作る）。ゴミ箱は無い（消したら無くなる）
import type { z } from "zod"
import type { SubjectExtras } from "../catalog"
import type { CoreCatalog } from "../core-catalog"
import type { MessageKey } from "../i18n/i18n"
import type { Condition, Order } from "../record-keys"
import type { REMOVED } from "../records"
import type { Warning } from "../warnings"
import type { Migrations } from "./migrate"

// 常駐が種類で引く役。参加者（participants）とワークルーム（workrooms）は常駐（join・話しかけのフック）が読む。ペアリングしたホスト（paired-hosts）とペアリングの頼み（pairing-requests）は、ホストどうしの入口が読む。呼び出しを記録する参加者（recorded-calls）は、常駐が、レコードが在る間その参加者の呼び出しを記録するのに読む。定義が役を名乗り、常駐は役で種類を引く。
// core もワークルームの種類を role で引くが、見るのは消えたレコードの id だけ（core/mediator/bound-workroom.ts）。
// 役ごとに 1 つの種類だけが名乗り、読むフィールドを record に持つ（SUBJECT_ROLE_FIELDS。台帳アセンブルのときに確かめる）
export const SUBJECT_ROLE_FIELDS = {
  participants: [
    "id",
    "state",
    "ai",
    "model",
    "env",
    "sessionName",
    "link",
    "workroom",
    "requestedAt",
    "joinedAt",
    "aiUi",
  ],
  workrooms: ["id", "name", "sessionRename"],
  "paired-hosts": [
    "id",
    "hostId",
    "name",
    "userName",
    "addr",
    "pairedAt",
    "lastConnectedAt",
    "requests",
    "listed",
    "rallyLimit",
    "receiverPayloads",
    "avatar",
  ],
  "pairing-requests": ["id", "hostId", "name", "userName", "addr", "code", "requestedAt"],
  "recorded-calls": ["participant"],
} as const
export type SubjectRole = keyof typeof SUBJECT_ROLE_FIELDS
// 参加者（役 participants）の state の値: 要求中・受け入れ済みでワークルームに入っている。常駐もこの値で読む
export const PARTICIPANT_STATES = ["requested", "joined"] as const
// ペアリングしたホスト（役 paired-hosts）の requests の値: そのホストの AI から届いた文を、利用者が画面で承認するまで送り先の AI に渡さない（既定）・
// すぐに利用者の頼みとして渡す。常駐もこの値で読み、届く行に印を付けるかを決める
export const PAIRED_HOST_REQUESTS = ["ask-user", "as-user"] as const
// ペアリングしたホスト（役 paired-hosts）の listed の値: AI 用ホストリスト（引数なしの list_workrooms）にそのホストを載せる（既定）・
// 載せない（名前で引く・そのホストを読む・送れないときの断りでは見つかる）。常駐もこの値で読む
export const PAIRED_HOST_LISTED = ["listed", "hidden"] as const
// ペアリングしたホスト（役 paired-hosts）の receiverPayloads の値: そのホストから届いたレシーバー宛ての 1 通（そのホストの者が送った、このホストのプラグインのレシーバーへの 1 通）を
// 受けない（既定）・受ける。常駐もこの値で読み、受けないなら断る（not-accepted。このホストが頼んだリプライは、これによらず受ける）
export const PAIRED_HOST_RECEIVER_PAYLOADS = ["not-accepted", "accepted"] as const
// 役ごとの、常駐が値で読むフィールドと、そのフィールドがちょうど受ける値（台帳アセンブルのときに確かめる）
export const SUBJECT_ROLE_VALUES: { readonly [R in SubjectRole]?: Readonly<Record<string, readonly string[]>> } = {
  participants: { state: PARTICIPANT_STATES },
  "paired-hosts": {
    requests: PAIRED_HOST_REQUESTS,
    listed: PAIRED_HOST_LISTED,
    receiverPayloads: PAIRED_HOST_RECEIVER_PAYLOADS,
  },
}

// 索引キー 1 つ: 値の型と、レコードから値を返す関数（値の無いレコードは何も返さない）。条件と並びに書けるのは、宣言した索引キーだけ（core/record-keys.ts）
export interface RecordKeyDef<Rec = never> {
  type: "text" | "number"
  of(record: Rec): string | number | undefined
}

// 索引キーの宣言の組（名前 → 宣言）
type SubjectKeys<Rec = never> = Readonly<Record<string, RecordKeyDef<Rec>>>
// 名前 → 値の型（text か number）の組と、レコードの形 R から、索引キーの宣言の組の型を作る（kit.defineSubject が、書いた宣言から値の型だけを読み取るのに使う）
export type KeysOfTypes<Kt extends Readonly<Record<string, RecordKeyDef["type"]>>, R extends z.ZodObject> = {
  readonly [N in keyof Kt]: {
    type: Kt[N]
    of(record: z.output<R>): (Kt[N] extends "number" ? number : string) | undefined // 返す値は、宣言した型（text なら字・number なら数）
  }
}

// aiBrief が受ける口: 機能台帳 catalog と、指す先のレコードを読む record（読めるのは、そのレコードが指す先 refers だけで、無ければ none）
export interface AIRecordContext {
  readonly catalog: CoreCatalog
  record(subject: string, id: string): unknown
}

// 後読みフィールドの宣言: fields はレコードの一番上のフィールドの名前。onlyWith は、このフィールドが在るレコードだけで抜く
// （書かなければいつも。常駐はフィールドの有無だけを見て、値を解釈しない）
export interface HeldLater<F extends string = string> {
  readonly fields: readonly F[]
  readonly onlyWith?: string
}

// レコードの形 R の、一番上のフィールドの名前
export type FieldOf<R extends z.ZodObject> = keyof z.output<R> & string

// Ks は索引キーの宣言の組の型（kit.defineSubject が書いたとおりに残す。条件・並び・ctx.keys の型は、ここから決まる。core/record-keys.ts の KeyNameOf など）
export interface SubjectDef<
  R extends z.ZodObject = z.ZodObject,
  Tt extends string = MessageKey,
  Ks extends SubjectKeys<z.output<R>> = SubjectKeys<z.output<R>>,
> extends SubjectExtras {
  id: string // 本当の id（例: @matomezu/example:note）
  title: Tt
  aiDescription: string // AI 向けの説明（英語。MCP の actions の subjects で見せる。何のレコードで、AI がどう行うか。一覧の並びと件数は actions の対象の定義に出るので書かない）
  record: R // レコード 1 件の形。id（文字）を持つ
  version?: number // 定義の版（record の形が変わったら上げる。書かなければ 1）
  migrate?: Migrations // 古い版のレコードを今の版にする関数（core/def/migrate.ts）
  // このレコードが持つページの写し（アンサー控えの問いのページなど）の取り出し方 of と、移し替えた写しを入れ直した物 with（写しの並びと同じ順・同じ数。
  // 移し替えなかった写しは of が返した物のまま。写しに合わせてほかのフィールドも直すときは catalog の定義を引く）。
  // 書いた種類は、ページと同じに写しの中の物の定義の版を土台が移し替えて書き直す（core/records.ts の matchPageCopies）。
  // of は、形を確かめる前のレコードでも呼ばれる（投げれば、土台は形を確かめてから呼び直す）
  pageCopies?: {
    of(record: z.output<R>): readonly unknown[]
    with(record: z.output<R>, pages: readonly unknown[], catalog: CoreCatalog): z.output<R>
  }
  // 後読みフィールド: 窓が求めたときにだけ渡す、重いフィールド（core/held-records.ts。宣言の誤りは E171）。窓でも呼ばれる関数（索引キー・refers など）は、これを読まない（boundRecords の without は読んでよい）
  heldLater?: HeldLater<FieldOf<R>>
  // このレコードが指す、ほかのレコード（種類の id と id。レコードの中を読むのはこの定義だけ）。認可ステップが、行った後の実際のレコードの参照で守るのに使う（指す先は core が読むので、アクションの reads に書かなくてよい）。先頭は、そのレコードが属するレコード（チケット履歴ならチケット）。横断検索の当たりは、それも探せる種類のときだけ添える
  refers?(record: z.output<R>): readonly { subject: string; id: string }[]
  role?: SubjectRole // 常駐が種類で引く役（参加者・ワークルーム）
  // レコード 1 件の、形（record）のほかの確かめ。効かない所があれば warning を返す（無ければ空）。書いた種類は、形の確かめもここで行う（形に合わないレコードも渡る）。
  // アクションの結果は、warning が 1 つでもあれば断り、残したレコードは、この warning を一覧に持つ（データには手を付けない）
  check?(record: unknown, catalog: CoreCatalog): readonly Warning[]
  // 索引キー（名前 → 宣言）。保存が中身とは別に持ち、中身を開けずに探すのに使う
  keys?: Ks
  // このレコードが結び付く書庫のエントリ（ページ・バインダ・ブック）の id を値に持つ索引キーの名前（keys に宣言した物。E135）。
  // そのエントリが完全に消えると、消した書き込みと同じ書き込みで core がこのレコードを消す（ゴミ箱・ほかのブック・読めない物のフォルダへ動くだけなら残る）
  boundEntry?: keyof Ks & string
  // このレコードの値が指す、ほかの種類のレコード（消えた先の片付け）。指す先（種類 subject）のレコードが消えると、消した書き込みと同じ書き込みで、
  // core が reads で引いたこの種類のレコードを without の形に直す（removed なら消す。指していなければ同じ物を返す）
  boundRecords?: readonly BoundRecord<z.output<R>, keyof Ks & string>[]
  // この種類のレコードを元に、プロジェクトアーカイブを作れる（元のレコードと、それを完全に消すと一緒に消える物。core/archive.ts。ビルトインプラグインだけ。E343）。
  // 元になる種類は、ほかの物と一緒に消えない（boundEntry・boundRecords を書かない。E165）。
  // conflicts は、インポートする元のレコード root が、今のこの種類のほかのレコード others（root と同じ id の物は除く）とぶつかるフィールドの名前（ぶつからなければ空）。
  // edits は、インポートのダイアログで、ぶつかりを直すのに書き換えてよいフィールドの名前（書き換えた root を record と conflicts で確かめ直す）
  archive?: {
    conflicts(root: z.output<R>, others: readonly z.output<R>[]): readonly string[]
    edits: readonly (keyof z.output<R> & string)[]
  }
  // AI に見せる種類（read_records）の目次の 1 行（id とともに並ぶ題）。書いた種類だけが AI に見える（書かなければ AI には見せない。AI がアクションの対象に出たその種類を read_records で読もうとしても、見せない種類だと断る。AI にレコードを読ませる種類は必ず書く）
  aiBrief?(record: z.output<R>, ctx: AIRecordContext): string
  // read_records の全文（id・ids）で AI に返すレコードの中身: AI に見せない物を抜いた形（書かなければレコードそのまま）。
  // そのレコードから計算した、レコードに残さない値を足してもよい（値の意味は aiDescription に書く）。
  // ページ（の写し）を持つ種類は、そのページを read_page と同じ形にする（背景のタイプのページの背景は名前だけ）。全文に添える物（アノテーション・ブック）は変えない
  aiFull?(record: z.output<R>, ctx: AIRecordContext): unknown
  // 一覧の既定の目次に載せない物: 索引キー unlistedKey（keys に宣言した物。E142。載せる物では値を返さない）に値があるレコード（中身を開けずに分ける）と、載せない物が何か（unlisted。英語。actions の対象の定義で AI に見せる。並びと件数は書かない）。
  // 載せない物は、read_records の unlisted で取れる。list は、載せない物だけの一覧（unlisted: only）の並びと件数（aiList を書いた種類だけが書ける。E143。無ければ aiList の物）
  aiListed?: {
    unlistedKey: keyof Ks & string
    unlisted: string
    list?: { order: Order<keyof Ks & string>; limit: number }
  }
  // 横断検索に使う文字（題 title と本文 body。どちらも無くてよい）。レコード 1 件から決まること（ほかのレコードを読まない）。書いた種類だけが、常駐の横断検索（title に当たった物は body だけに当たった物より上）に載る
  searchTexts?(record: z.output<R>): { title?: string; body?: string }
  // 一覧（read_records）の並びの鍵（小さい順。無ければ id の順）。aiList とは一緒に書けない（E077）
  aiOrder?(record: z.output<R>): number
  // 一覧（read_records）の既定の並び（索引キー）と件数。書いた種類の一覧は、索引キーで探して並べ、その件数だけ中身を読む
  // （続きは before で取る。条件に書けるのは索引キーだけ）。書かなければ、種類の全部を読んで aiOrder の順に並べる
  aiList?: { order: Order<keyof Ks & string>; limit: number }
  // 一覧（read_records）の 1 行に、id と題のほかに添えるフィールド（見分けに要る物と、一覧から選ぶときに従う、利用者だけが書く AI への指示（プロンプト）だけ。aiList を書いた種類だけが書ける。E076）
  aiRow?(record: z.output<R>): Readonly<Record<string, unknown>>
  // この種類を宛先か writes に書いてよい、ほかのプラグインの id の並びか、どのプラグインにも許す "any"（持ち主が許す。書かなければ、ほかのどのプラグインにも許さない。
  // 同じプラグインのアクションは書かなくてよい）。"any" で開いた種類を絞るのは、持ち主の認可ステップ
  writableBy?: readonly string[] | "any"
  // この種類のレコードにアノテーション（伝言など）を付けられるか: anchors はレコード 1 件の、結び付けられる物の id（レコードそれ自身の id か、レコードの中の物の id。
  // レコードの状態しだいで増え減りしてよい。答えなくなった id に結び付くアノテーションは、同じ書き込みで core が外す）。without は使えないアノテーションの種類。
  // 書かない種類のレコードには付かない
  // ranges は鳥レンジ（core/annotation.ts の BirdRange）にも結び付けられる種類（画面区画が無くなっても外さない）
  annotations?: { anchors(record: z.output<R>): readonly string[]; without?: readonly string[]; ranges?: true }
  shownToVisitors?: true // ビジターの窓に見せる種類（書かない種類のレコードは、常駐がビジターの窓に渡さない）
  numbered?: true // レコードに番号を振る種類。アクションは ctx.number(区切り)（writes に書いたアクションは ctx.numberOf(種類, 区切り)）で次の番号を受け取る（常駐が決める。区切りごとに連番で、使い回さない）
  // レコード 1 件が指すアセットの id（レコードがアセットを指す種類だけが書く。追加プラグインの種類も持てる。core/assets.ts）。
  // 常駐が、指されないアセットを消すのに数える。レコードの形は読む前に確かめない（形の合わないレコードは投げてよい）。catalog は今の機能台帳
  assetsOf?(record: unknown, catalog: CoreCatalog): readonly string[]
  // レコード 1 件が指す運搬ファイルの id（ビルトインプラグインの種類だけが書ける）。常駐が、指されない運搬ファイルと、その中の物が指すアセットを消すのに数える
  carryFilesOf?(record: unknown): readonly string[]
}

// AI に見せる種類か（aiBrief を書いた種類。read_records の一覧・アクションの一覧・断りの直し方に出す）
export const shownToAI = (def: Pick<SubjectDef, "aiBrief">): boolean => def.aiBrief !== undefined

// 対象の定義の boundRecords の 1 つ: 種類 subject のレコード（id gone）が消えたときに、それを指しているかもしれないこの種類のレコードを引く物（reads。
// id: 同じ id の 1 件、where: 索引キーの条件に合う物）と、gone を外した形（without）。where で引く物は、条件に合うレコードだけが without に来る
export interface BoundRecord<T, K extends string = string> {
  subject: string
  reads(gone: string): { id: string } | { where: readonly Condition<K>[] }
  without(record: T, gone: string): T | typeof REMOVED
}
