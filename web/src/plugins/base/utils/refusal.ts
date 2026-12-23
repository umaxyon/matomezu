// 断りの文言: アクションが断った結果を、利用者に伝える文言の鍵と、AI に伝える断り（Declined）にする
import type { MessageKey } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { Declined, Delegated } from "../../../core/def/action"
import { TITLE_TAKEN } from "../../../core/entry-titles"

// 断りが認可ステップが止めたものなら、そのステップの定義（ほかの理由の断りと、機能台帳に無いステップは undefined）
export const deniedStep = (catalog: CoreCatalog, done: { reason: string; permission?: string | symbol }) =>
  done.reason === "denied" && typeof done.permission === "string" ? catalog.permissions.get(done.permission) : undefined

// 断りの答えのうち、文言を決めるのに読む所
interface RefusedAnswer {
  reason: string
  permission?: string | symbol
  message?: MessageKey
}

// 認可ステップが止めたならそのステップの名前、run が画面の文言を添えて断ったならその文言、ほかの理由なら fallback（呼ぶ側がその操作で断られるわけを言う文言）
export function refusalMessage(catalog: CoreCatalog, done: RefusedAnswer, fallback: MessageKey): MessageKey {
  return deniedStep(catalog, done)?.title ?? done.message ?? fallback
}

// 断りを知らせるトーストの値（文言は refusalMessage と同じ）。値を返すだけで、出すのは呼ぶ側の showToast
export const refusalToast = (
  catalog: CoreCatalog,
  done: RefusedAnswer,
  fallback: MessageKey,
): { kind: "warn"; message: MessageKey } => ({ kind: "warn", message: refusalMessage(catalog, done, fallback) })

// 同じフォルダの中に同じ名前の物が在って、断られたか
export const titleTaken = (done: { ok: boolean; kind?: string | symbol }): boolean =>
  !done.ok && done.kind === TITLE_TAKEN

// アクションデリゲートで行ったアクション id が断った答え done の、AI への断り（run が理由を添えていれば、その理由）
export function delegatedDeclined(done: Exclude<Delegated<unknown>, { ok: true }>, id: string): Declined {
  switch (done.reason) {
    case "refused":
      return done.declined
    case "not-allowed":
      return { declined: `${id} is not allowed here (such as for a page type that leaves it out)` }
    case "bad-args":
      return { declined: `the args do not fit ${id}` }
    case "no-page":
      return { declined: "there is no such page" }
    case "unknown":
      return { declined: `${id} cannot be done here` }
  }
}

// 何が合わないかの文 text を添えた、run の断り。Done の値と同じ run から、その場で書いた形を混ぜて返すと、結果の型に undefined が入る。これで作った断りは混ざらない
export const declined = (text: string): { declined: string } => ({ declined: text })
