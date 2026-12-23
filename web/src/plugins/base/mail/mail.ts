// 郵便: 利用者に届く知らせ。種類は core/def/mail.ts。郵便 1 通は、base の対象の定義 mail（subject.ts）のレコード 1 件で、
// 届いた順は番号 order で決まる（番号を振る種類。使い回さない）。郵便の形（MailSchema）と確かめ（checkMail）は、ここが持つ（core は郵便を知らない）。
// 行き先 to（ブック・ページ・物の id か、レコード）は任意で、在るかは送るときには確かめない（開くときに無ければ、無いと見せる）。
// 既読は 2 つ: 郵便そのものを見た時点 seenAt と、郵便が示した物（行き先）を見た時点 visitedAt
import { z } from "zod"
import type { Actor } from "../../../core/actor"
import { type CoreCatalog, ofDisabledPlugin } from "../../../core/core-catalog"
import { idRef } from "../../../core/id-ref"
import { splitId } from "../../../core/names"
import { type Warning, warning } from "../../../core/warnings"

// 郵便の送り手の種類: アクターの種類（core/actor.ts）の AI と利用者と、matomezu（base が常駐の行う役で足す待ち催促。wait-nudge）
const SENDER_KINDS = ["ai", "user", "matomezu"] as const satisfies readonly (Actor["kind"] | "matomezu")[]

// 行き先の 3 つの形: ブックかブックの外のバインダ book（とその中のページ・ページの中の物 ids）、どこに在るかを言わないページ page（とその中の物）、
// レコード（対象の定義の種類 kind と id）
const BOOK_PLACE = {
  book: idRef(z.string().min(1)),
  page: idRef(z.string().min(1)).optional(),
  ids: z.array(z.string().min(1)).min(1).optional(),
}
const PAGE_PLACE = { page: idRef(z.string().min(1)), ids: BOOK_PLACE.ids }
const RECORD_PLACE = { kind: z.string().min(1), id: idRef(z.string().min(1)) }
// 送るアクションの引数の行き先（知らない項目は断る）
export const PlaceArgSchema = z.union([
  z.strictObject(BOOK_PLACE),
  z.strictObject(PAGE_PLACE),
  z.strictObject(RECORD_PLACE),
])

export const MailSchema = z.object({
  id: z.string().min(1),
  mail: z.string().min(1), // 種類の id
  from: z.string(), // 送り手の名前（AI が付けた、セッションを見分ける名前など）
  sentAt: z.string(), // 届いた時点
  to: z.union([z.object(BOOK_PLACE), z.object(PAGE_PLACE), z.object(RECORD_PLACE)]).optional(),
  seenAt: z.string().optional(), // 利用者が郵便を見た時点（無ければ未読）
  visitedAt: z.string().optional(), // 利用者が行き先を見た時点（無ければまだ）
  props: z.unknown(), // 種類ごとの形（種類の props で確かめる）
  order: z.number().int().min(1), // 届いた順の番号（AI には見せない）
  sender: z
    .object({
      participant: z.string().min(1),
      workroom: z.string().min(1), // 送ったときに入っていたワークルームの id（参加者リストの行に、答えを待つ郵便を出す先。送り手の鳥と配色は、このワークルームの今の物を引く）
    })
    .optional(), // 送信時に参加済みだった送り手と、そのワークルーム
  senderKind: z.enum(SENDER_KINDS), // 送り手が AI か利用者か（送るアクションのアクターの種類）、matomezu か
  // ペアリングしたホストの利用者が送った郵便の、そのホストの id（名前とアバターは、見せるときにペアリングしたホストのレコードから引く。返信の受け手）
  fromHost: z.string().min(1).optional(),
})
export type Mail = z.output<typeof MailSchema>
export type MailSenderKind = Mail["senderKind"]
// 行き先（どれかの形）と、レコードでない形・レコードの形
export type MailTo = NonNullable<Mail["to"]>
// 行き先がページ・ブック・バインダの物（レコードでない行き先）
export type StagePlace = Exclude<MailTo, { kind: string }>
export type RecordPlace = Extract<MailTo, { kind: string }>

// 行き先 to が名指す物の id: レコードか、ブックかバインダか、（それを言わなければ）ページ
export const placeId = (to: MailTo): string => ("kind" in to ? to.id : "book" in to ? to.book : to.page)
// 行き先 to がレコードか
export const isRecordPlace = (to: MailTo): to is RecordPlace => "kind" in to

// 行き先にできるレコードの種類: どれかのスクリーンの定義が、スクリーンが見せるレコードとして名乗る種類（ほかの種類は、利用者が開けない）
export const recordPlaceKinds = (catalog: Pick<CoreCatalog, "screens">): ReadonlySet<string> =>
  new Set([...catalog.screens.values()].flatMap(s => (s.showsRecord ? [s.showsRecord.kind] : [])))

// 郵便を送るアクション（mail-send・proposal-send）の本文の上限。長い事はブックのページに書き、郵便はそこを案内する。
// 送るときの上限で、残した郵便を確かめる郵便の種類の props の上限とは別
export const SENT_BODY_MAX = 300

// 手紙 1 通に添えられる画像の数（アセットの id の並び）
export const LETTER_IMAGES_MAX = 5
// 手紙の題と本文の長さの上限（送信箱のレターも同じ）
export const LETTER_TITLE_MAX = 80
export const LETTER_BODY_MAX = 4000

// 番号を振る区切りの名前（郵便は利用者に 1 つの並びなので、区切りは 1 つ）
export const MAIL_ORDER_SCOPE = "mail"

// 郵便 1 通の効かない所（種類が機能台帳に無い W022。無効のプラグインの種類は除く・形が合わない W023）の warning。データには手を付けない（画面は題を「郵便」として出す）。
// 対象の定義 mail の check に書き、アクションの結果の確かめ（core/perform-checks.ts）と、残したレコードの確かめ（core/records.ts の checkRecords）が呼ぶ
export function checkMail(catalog: CoreCatalog, record: unknown): Warning[] {
  const m = (typeof record === "object" && record !== null ? record : {}) as Partial<Record<keyof Mail, unknown>>
  const kind = typeof m.mail === "string" ? m.mail : ""
  const owner = splitId(kind).owner ?? ""
  const def = catalog.mails.get(kind)
  if (!def) return ofDisabledPlugin(catalog, kind) ? [] : [warning("W022", owner, { id: String(m.id), mail: kind })]
  return MailSchema.safeParse(m).success && def.props.safeParse(m.props).success
    ? []
    : [warning("W023", owner, { id: String(m.id), mail: kind })]
}

// 郵便のレコードを、届いた順（order の小さい順）に並べる。中の 1 通ずつは確かめずに持ち、order が数でない郵便はいちばん古い所に置く（同じ順は id の順）
export function mailsInOrder(records: readonly unknown[]): readonly Mail[] {
  const key = (m: unknown) => {
    const order = (m as { order?: unknown } | null)?.order
    return typeof order === "number" ? order : 0
  }
  const id = (m: unknown) => String((m as { id?: unknown } | null)?.id ?? "")
  return [...records].sort((a, b) => key(a) - key(b) || (id(a) < id(b) ? -1 : id(a) > id(b) ? 1 : 0)) as Mail[]
}
