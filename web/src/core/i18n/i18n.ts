// 文言を言語に合わせて出す。文言は、インスタンスの機能台帳が持つ文言の表（土台の文言・プラグインの文言・言語パックの訳）から引く
import type { Lang, LanguagePackDef, MessageKey, Translations } from "./messages"

export type { Lang, MessageKey }
export type Messages = ReadonlyMap<string, Translations>

// 文言に埋める値。{ message } は、その鍵の文言を同じ言語で出して埋める（断った認可ステップの名前など）
export type Params = Readonly<Record<string, string | number | { message: MessageKey }>>

// 指定した言語の訳、en の訳、鍵の順で文を選び、引数を埋める
export function translate(messages: Messages, lang: Lang, key: MessageKey, params: Params = {}): string {
  const t = messages.get(key)
  const text: string = t?.[lang] ?? t?.en ?? key
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = params[name]
    if (value === undefined) return whole
    return typeof value === "object" ? translate(messages, lang, value.message) : String(value)
  })
}

// 言語タグ（小文字にした物）→ それを受け持つ言語。どのパックも自分の言語を受け持ち、alsoFor の言語タグも受け持つ。
// ほかのパックの言語でもある alsoFor（shadowed）と、2 つの言語が alsoFor に書いた言語タグ（shared）は、どちらにも寄せない
export function langTagsOf(packs: readonly LanguagePackDef[]): {
  tags: ReadonlyMap<string, Lang>
  shadowed: readonly { pack: LanguagePackDef; tag: Lang; other: Lang }[]
  shared: readonly { pack: LanguagePackDef; tag: Lang; other: Lang }[]
} {
  const tags = new Map<string, Lang>()
  for (const p of packs) tags.set(p.lang.toLowerCase(), p.lang)
  const claimed = new Map<string, Lang>()
  const shadowed: { pack: LanguagePackDef; tag: Lang; other: Lang }[] = []
  const shared: { pack: LanguagePackDef; tag: Lang; other: Lang }[] = []
  const dropped = new Set<string>()
  for (const p of packs)
    for (const tag of p.alsoFor ?? []) {
      const key = tag.toLowerCase()
      const own = tags.get(key)
      if (own !== undefined) {
        if (own !== p.lang) shadowed.push({ pack: p, tag, other: own })
        continue
      }
      const other = claimed.get(key)
      if (other === undefined) claimed.set(key, p.lang)
      else if (other !== p.lang) {
        shared.push({ pack: p, tag, other })
        dropped.add(key)
      }
    }
  for (const [key, lang] of claimed) if (!dropped.has(key)) tags.set(key, lang)
  return { tags, shadowed, shared }
}

// 好む言語の並び（ブラウザの言語など。好む順）から、インスタンスにある最初の言語を選ぶ。大文字小文字は見ない。
// 好む言語 1 つは、言語タグを長い方から短くして（zh-Hant-TW → zh-Hant → zh）、受け持つ言語のある最初の物で決める。無ければ英語
export function detectLang(preferred: readonly string[], tags: ReadonlyMap<string, Lang>): Lang {
  for (const p of preferred) {
    const parts = p.toLowerCase().split("-")
    for (let n = parts.length; n > 0; n--) {
      const hit = tags.get(parts.slice(0, n).join("-"))
      if (hit) return hit
    }
  }
  return "en"
}
