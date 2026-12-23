// 変更提案郵便の中身の形と、それを読む小さな口（proposal.ts と、郵便の対象の定義 subject.ts の両方が読む。subject.ts を読まない）
import { z } from "zod"
import { PALETTE } from "../../../core/color"
import type { CoreCatalog } from "../../../core/core-catalog"
import { idRef } from "../../../core/id-ref"
import { kit } from "../kit"
import type { Mail } from "./mail"

// 変更提案郵便の種類の id（プラグインの名前を付ける前）
export const PROPOSAL_KIND = "proposal"

// 乗せた変更 1 つ: アクションと引数と、ページが対象のアクションなら宛先のページ（perform の on と同じ形。ブックが対象のアクションには書かない）
const ChangeSchema = z.strictObject({
  action: z.string().min(1),
  args: z.unknown(),
  on: z.strictObject({ page: idRef(z.string().min(1)) }).optional(),
})
export const ChangesSchema = z.array(ChangeSchema).min(1).max(50)
export type Change = z.output<typeof ChangeSchema>

// 当たる物の自分の値: 物のある所（ページの id。バインダとブックそのものは、ブックの id）→ 物の id → 値
export const SnapshotSchema = z.record(z.string(), z.record(z.string(), z.unknown()))
export type Snapshot = z.output<typeof SnapshotSchema>

export const ProposalSchema = z.strictObject({
  title: z.string().trim().min(1).max(80), // 題（一覧・しおり・郵便箱の画面の見出し）
  body: z.string().max(4000), // 本文（AI が書いた変更の説明。空でもよい）
  // 変えるブック。無ければ、ページ page 1 枚への変更（そのページがどこに在るかによらない。book か page のどちらかは在る）
  book: z.string().min(1).optional(),
  page: z.string().min(1).optional(), // 変えるページ（許可スコープ。book が在って、ページを持たないか、いくつものページを変えるなら無い）
  changes: ChangesSchema, // 乗せたアクション（順に行う）
  snapshot: SnapshotSchema, // 当たる物の、送った時の自分の値（物のある所〈ページの id か、ブックの id〉→ 物の id → 値）
  defVersions: z.record(z.string(), z.number().int().min(1)).optional(), // 変えるページの物の定義の、送った時の版（定義の id → 版。今の版と違えば、この提案は使えない）
  appliedAt: z.string().optional(), // 反映した時点
  failedAt: z.string().optional(), // 反映が失敗した時点
  changed: z.array(z.string()).optional(), // 失敗したときの、変わった・無くなった物の id
})
export type ProposalProps = z.output<typeof ProposalSchema>

// 提案 p が変える物の id: ブックか、（ブックを言わなければ）ページ
export const proposedEntry = (p: { book?: string; page?: string }): string => p.book ?? p.page ?? ""

// 利用者に許しを求める提案（利用者限定の提案対象。proposable.ts）が乗せる、利用者だけのアクション 1 つ: アクションと引数と、レコードが対象なら宛先のレコード
export const AskedSchema = z.strictObject({
  action: z.string().min(1),
  args: z.unknown(),
  on: z.strictObject({ record: idRef(z.string().min(1)) }).optional(),
})
export type Asked = z.output<typeof AskedSchema>

const WordSchema = z.union([
  z.strictObject({ text: z.string() }),
  z.strictObject({ message: z.string().min(1) }),
  z.strictObject({ message: z.string().min(1), params: z.record(z.string(), z.union([z.string(), z.number()])) }),
])
const TextSchema = z.union([
  WordSchema,
  z.strictObject({ list: z.array(WordSchema).readonly() }),
  z.strictObject({ color: z.enum(PALETTE), label: WordSchema }),
])

// 利用者が断るときに書ける理由の長さの上限
export const DECLINE_REASON_MAX = 300

export const AskSchema = z.strictObject({
  title: ProposalSchema.shape.title,
  body: z.string().trim().min(1).max(4000), // AI が書いた理由
  asked: AskedSchema, // 利用者が許せば、窓が利用者として行うアクション
  proposed: z
    .array(
      z.union([
        z.strictObject({ where: z.array(TextSchema).min(1).readonly(), before: TextSchema, after: TextSchema }),
        z.strictObject({ follows: TextSchema }),
      ]),
    )
    .min(1), // 送った時に作った、変わる所と、一緒に起きる事の全部
  defVersions: ProposalSchema.shape.defVersions, // 読んだレコードの種類の、送った時の定義の版（種類の id → 版）
  appliedAt: z.string().optional(), // 許して行った時点
  declinedAt: z.string().optional(), // 断った時点
  reason: z.string().max(DECLINE_REASON_MAX).optional(), // 断った理由（書かなければ無い）
  failedAt: z.string().optional(), // 許したが行えなかった時点
  failedBecause: z.enum(["changed", "refused"]).optional(), // 行えなかったわけ: 送ったあとに変わっていた・アクションが断られた
})
export type AskProps = z.output<typeof AskSchema>

// 変更提案郵便の中身の 2 つの形: 編集ロックで断られた変更（ProposalProps）と、利用者に許しを求める提案（AskProps）
export type AnyProposal = ProposalProps | AskProps
export const isAsk = (p: AnyProposal): p is AskProps => "asked" in p

// 許しを求める提案の、読んだレコードの種類の送った時の版 defVersions が今の版と違うか（種類が無くなったときも違う）
export const askOutdated = (catalog: CoreCatalog, defVersions: AskProps["defVersions"]): boolean =>
  Object.entries(defVersions ?? {}).some(([id, v]) => {
    const def = catalog.subjects.get(id)
    return def === undefined || (def.version ?? 1) !== v
  })

// 送った時の定義の版 defVersions が今の定義の版と違うか（今の機能台帳に在る定義だけを比べる。無い定義は、当たる物が読めるかの確かめに任せる。
// 定義の版を持たない提案は違わない）
export const outdated = (catalog: CoreCatalog, defVersions: ProposalProps["defVersions"]): boolean =>
  Object.entries(defVersions ?? {}).some(([id, v]) => {
    const def = catalog.items.get(id) ?? catalog.pageTypes.get(id)
    return def !== undefined && (def.version ?? 1) !== v
  })

// 提案 p が、反映も失敗もせず、断られてもいないか
export const unsettled = (p: AnyProposal): boolean => !p.appliedAt && !p.failedAt && !(isAsk(p) && p.declinedAt)

export const AnyProposalSchema = z.union([
  ProposalSchema.refine(p => p.book !== undefined || p.page !== undefined),
  AskSchema,
])

// 郵便 mail の変更提案の中身（変更提案郵便でない・形が合わない郵便なら undefined。郵便箱には形の合わない郵便も残る）
export const proposalOf = (mail: Mail | undefined): AnyProposal | undefined =>
  mail?.mail === kit.name(PROPOSAL_KIND) ? AnyProposalSchema.safeParse(mail.props).data : undefined
