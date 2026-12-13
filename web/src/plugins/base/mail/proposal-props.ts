// 変更提案郵便の中身の形と、それを読む小さな口（proposal.ts と、郵便の対象の定義 subject.ts の両方が読む。subject.ts を読まない）
import { z } from "zod"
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
  book: z.string().min(1), // 変えるブック
  page: z.string().min(1).optional(), // 変えるページ（許可スコープ。ページを持たないブックや、いくつものページを変えるなら無い）
  changes: ChangesSchema, // 乗せたアクション（順に行う）
  snapshot: SnapshotSchema, // 当たる物の、送った時の自分の値（物のある所〈ページの id か、ブックの id〉→ 物の id → 値）
  defVersions: z.record(z.string(), z.number().int().min(1)).optional(), // 変えるページの物の定義の、送った時の版（定義の id → 版。今の版と違えば、この提案は使えない）
  appliedAt: z.string().optional(), // 反映した時点
  failedAt: z.string().optional(), // 反映が失敗した時点
  changed: z.array(z.string()).optional(), // 失敗したときの、変わった・無くなった物の id
})
export type ProposalProps = z.output<typeof ProposalSchema>

// 送った時の定義の版 defVersions が今の定義の版と違うか（今の機能台帳に在る定義だけを比べる。無い定義は、当たる物が読めるかの確かめに任せる。
// 定義の版を持たない提案は違わない）
export const outdated = (catalog: CoreCatalog, defVersions: ProposalProps["defVersions"]): boolean =>
  Object.entries(defVersions ?? {}).some(([id, v]) => {
    const def = catalog.items.get(id) ?? catalog.pageTypes.get(id)
    return def !== undefined && (def.version ?? 1) !== v
  })

// 提案 p が、反映も失敗もしていないか
export const unsettled = (p: ProposalProps): boolean => !p.appliedAt && !p.failedAt

// 郵便 mail の変更提案の中身（変更提案郵便でない・形が合わない郵便なら undefined。郵便箱には形の合わない郵便も残る）
export const proposalOf = (mail: Mail | undefined): ProposalProps | undefined =>
  mail?.mail === kit.name(PROPOSAL_KIND) ? ProposalSchema.safeParse(mail.props).data : undefined
