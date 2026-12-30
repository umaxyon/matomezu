// アクションの断り: perform が返す断りの形と、断りを作る関数（perform のどのファイルも値で読まない、perform の一番下）

import type { z } from "zod"
import type { Declined } from "./def/action"
import { IN_BACKYARD } from "./entries"
import { clashedSystemFolder, type Naming, TITLE_TAKEN } from "./entry-titles"
import type { Library } from "./folders"
import type { MessageKey } from "./i18n/i18n"
import { idInText } from "./id-in-text"
import type { Denied } from "./perform-permit"

// denied は認可ステップが止めたこと（permission はそのステップの id）。refused の detail・kind は、run が添えた断った理由の文と断りの種類（def/action.ts の Declined）。not-allowed で止めたのが利用者の設定の項目ごとのステップなら、
// setting にその項目の id、because に理由（user-only は利用者だけが変える項目、fixed はコントロールセンターが変えさせない項目。参加のステップなら not-joined は参加が確定していない AI。visitor は、その窓の中だけで行えるアクションのほかを頼んだビジター）
type Refusal = "unknown" | "not-allowed" | "bad-args" | "refused"
export type NotAllowed = {
  ok: false
  reason: "not-allowed"
  setting?: string
  because?: "user-only" | "fixed" | "not-joined" | "visitor"
}
// 宛先のページが無い（ブックのどこにも無い・ゴミ箱のブックにある・2 冊にある）。detail は AI への説明に載る英語の文
export type NoPage = { ok: false; reason: "no-page"; detail: string }
// 引数が形に合わない。issues は zod が見つけた合わない所（AI への文は engine が作る）
export type BadArgs = { ok: false; reason: "bad-args"; issues: readonly z.core.$ZodIssue[] }
export type Refused =
  | { ok: false; reason: Exclude<Refusal, "not-allowed" | "refused" | "bad-args"> }
  | BadArgs
  | NoPage
  // detail は AI への説明（何が当たらなかったか）。kind は断りの種類（run が添えた名前か、土台の種類。土台の種類は名前空間が付かない）。systemFolder は、名前が重なる断り（title-taken）で、重なった相手がシステムフォルダのときの、その印（定義の id）。
  // message は run が添えた、画面に出す断りの文言
  | { ok: false; reason: "refused"; detail: string; kind?: string; systemFolder?: string; message?: MessageKey }
  | NotAllowed
  | Denied

// 宛先のページが無いときの断り（直し方も言う）
export const noPage = (wanted: string): NoPage => ({
  ok: false,
  reason: "no-page",
  detail: `there is no page with the id ${idInText(wanted)} (on.page is the id of a page; read_book and read_folder list pages)`,
})

// バインダ背景のページ wanted に、アノテーションのアクションか、AI の slide で付かないページが対象のアクションを向けた断り（reason は noPage と同じ）
export const binderBackgroundPage = (wanted: string): NoPage => ({
  ok: false,
  reason: "no-page",
  detail: `the page ${idInText(wanted)} is a binder background, which takes no annotations and is changed only by the actions on a page's slide (such as slide-place): read it with read_background (with the id of its binder)`,
})

export const badArgs = (error: z.ZodError): BadArgs => ({ ok: false, reason: "bad-args", issues: error.issues })

// 名前が重なる断り（説明 detail）。書庫 library のフォルダ clashes（titleClashes）で重なった相手がシステムフォルダなら、その印を添える（名前は naming で引く）
function titleTakenOf(detail: string, library: Library, clashes: readonly string[], naming: Naming): Refused {
  const systemFolder = clashedSystemFolder(library, clashes, naming)
  return { ok: false, reason: "refused", kind: TITLE_TAKEN, detail, ...(systemFolder ? { systemFolder } : {}) }
}

// 同じフォルダ（ゴミ箱の直下を除く）の中で、名前が重なる断り
export const titleTaken = (library: Library, clashes: readonly string[], naming: Naming): Refused =>
  titleTakenOf(
    "an entry with the same title is already in the same folder (titles do not repeat within a folder); use another title",
    library,
    clashes,
    naming,
  )

// ブックの並びかバインダの中で、名前が重なる断り
export const titleTakenInBook: Refused = {
  ok: false,
  reason: "refused",
  kind: TITLE_TAKEN,
  detail:
    "a page or binder with the same title is already in the same book or binder (titles do not repeat there); use another title",
}

// 言語を変えると、その言語で引く名前（システムフォルダ）が、同じフォルダのほかの物と重なる断り
export const languageTitleTaken = (library: Library, clashes: readonly string[], naming: Naming): Refused =>
  titleTakenOf(
    "in that language, the title of a system folder would be the same as that of another entry in the same folder; rename that entry first",
    library,
    clashes,
    naming,
  )

// バックヤードの決まりを守らない断り（detail は AI への説明に載る英語の文）
export const refusedInBackyard = (detail: string): Refused => ({
  ok: false,
  reason: "refused",
  kind: IN_BACKYARD,
  detail,
})

// 断りの種類: 利用者でない者が、ゴミ箱に入れずに消す・ゴミ箱の中の物を消すか外へ出す（土台が断るので、名前空間は付かない。NotAllowed の because の user-only は、利用者だけが変える設定の項目で、これとは別）
const USER_ONLY = "user-only"
export const refusedForUserOnly = (detail: string): Refused => ({
  ok: false,
  reason: "refused",
  kind: USER_ONLY,
  detail,
})

// 原因を言う規則の断り（detail は AI への説明に載る英語の文）
export type RefusedWith = { ok: false; reason: "refused"; detail: string }
export const refusedWith = (detail: string): RefusedWith => ({ ok: false, reason: "refused", detail })

// アクション id の run の断り ran を、perform の断りにする（添えた理由と種類を載せる）
export const ranRefused = (id: string, ran: Declined | null): Refused =>
  ran === null
    ? noReason(id)
    : {
        ok: false,
        reason: "refused",
        detail: ran.declined,
        ...(ran.kind === undefined ? {} : { kind: ran.kind }),
        ...(ran.message === undefined ? {} : { message: ran.message }),
      }

// run が理由を言わずに断った（null を返した）。run の型は null を返せないので、型を通らない JS のプラグインのための守り
export const noReason = (id: string): RefusedWith =>
  refusedWith(
    `${id} refused it without saying why (most often, something its args name is not there, or not in the state it needs); read what it names to check`,
  )

// 頼み方でなく、アクションの作りの間違いで断る（what は起きた事）
export const actionFault = (what: string): RefusedWith =>
  refusedWith(`${what}; this is a fault of the action, not of the request: tell the user`)

// run が返した結果が、土台の決まり what を守らない
export const brokenResult = (id: string, what: string): RefusedWith => actionFault(`the result of ${id} breaks ${what}`)

// ほかのレコード（others）を変えられない対象 target のアクションが、変えた
export const othersRefused = (id: string, target: string): RefusedWith =>
  brokenResult(id, `the rule that an action on ${target} changes no other records`)

// ページとバインダのタイプは作ったあと変えない
export const PAGE_TYPE_KEPT = "the type of a page or a binder does not change once it is made; make a new one instead"

// 断りの種類: 常駐が、待つ秒数を超えたアクションを打ち切った（internal/engine/perform.go の KindTimedOut と同じ値。土台の種類なので、名前空間は付かない）
export const TIMED_OUT = "timed-out"
// その原因として画面に出す文言
export const TIMED_OUT_TEXT: MessageKey = "Timed out"
