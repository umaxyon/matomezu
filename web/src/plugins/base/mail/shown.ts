// 郵便の見せ方: 郵便の種類の定義に、base が拡張ポイントで書き足すフィールド shown（郵便箱の一覧・しおり・郵便箱の画面に出す題と本文と、郵便箱の画面に出すコールアウト・スニペット・添えた画像。受信トレイの行の印はスロット mail-mark）
import type { CoreCatalog } from "../../../core/core-catalog"
import { fail } from "../../../core/errors"
import type { MessageKey, Params } from "../../../core/i18n/i18n"
import type { Callouts } from "../callouts/callouts"
import type { Snippets } from "../snippets/snippets"
import type { Mail } from "./mail"

// 種類が題と本文を作るときに使う、今の言語の t()（文言の鍵は kit.message で作った鍵）
export type MailT = (key: MessageKey, params?: Params) => string

declare module "../../../core/catalog" {
  interface MailExtras {
    // 題と本文（無ければ、題は種類の名前で、本文は無い）。t は今の言語の t()
    shown?: {
      title(props: never, t: MailT): string
      body?(props: never, t: MailT): string
      callouts?(props: never): Callouts // 郵便箱の画面で本文の下に並べる
      snippets?(props: never): Snippets // 郵便箱の画面でコールアウトの下に並べる
      images?(props: never): readonly string[] // 添えた画像（アセットの id。郵便箱の画面でスニペットの下に並べ、ページに保存できる）
    }
  }
}

// 郵便のレコード record が添えた画像（種類の shown が答える）。種類が機能台帳に無いか、形が合わなければ投げる（郵便箱が、指されないアセットを数えるのに使う。
// 数えきれない郵便があれば、常駐はアセットを消さない）
export function shownImagesOf(catalog: CoreCatalog, record: unknown): readonly string[] {
  const m = record as { id?: unknown; mail?: unknown; props?: unknown } | null
  const def = typeof m?.mail === "string" ? catalog.mails.get(m.mail) : undefined
  const cannot = () => fail("E140", { id: String(m?.id), kind: String(m?.mail) })
  if (!def) return cannot()
  if (!def.shown?.images) return []
  if (!def.props.safeParse(m?.props).success) return cannot()
  return def.shown.images(m?.props as never)
}

// 郵便 m の画面に出す中身（種類が答えなければ null。props が形に合わなければ null）。t は今の言語の t()
export function shownOf(
  catalog: CoreCatalog,
  m: Mail,
  t: MailT,
): { title: string; body: string; callouts: Callouts; snippets: Snippets; images: readonly string[] } | null {
  const def = catalog.mails.get(m.mail)
  if (!def?.shown || !def.props.safeParse(m.props).success) return null
  return {
    title: def.shown.title(m.props as never, t),
    body: def.shown.body?.(m.props as never, t) ?? "",
    callouts: def.shown.callouts?.(m.props as never) ?? [],
    snippets: def.shown.snippets?.(m.props as never) ?? [],
    images: def.shown.images?.(m.props as never) ?? [],
  }
}
