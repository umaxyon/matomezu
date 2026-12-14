// 文言を言語に合わせて出す。文言は、インスタンスの機能台帳が持つ文言の表（土台の文言・プラグインの文言・言語パックの訳）から引く
import type { Lang, MessageKey, Translations } from "./messages"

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

// 好む言語の並び（ブラウザの言語など。好む順）から、インスタンスにある最初の言語を選ぶ。大文字小文字は見ない。地域の付いた id（ja-JP）は言語の部分で見る。中国語は字で分け、繁体字（zh-Hant と、字の書かれない台湾・香港・マカオ）は zh-TW、簡体字（zh-Hans・中国・シンガポール・地域の無い zh）は zh-CN に寄せる。無ければ英語
export function detectLang(preferred: readonly string[], langs: readonly Lang[]): Lang {
  for (const p of preferred) {
    for (const id of candidates(p.toLowerCase())) {
      const hit = langs.find(l => l.toLowerCase() === id)
      if (hit) return hit
    }
  }
  return "en"
}

// 好む言語の 1 つを、インスタンスの言語の id と比べる順に並べる（小文字）
function candidates(id: string): readonly string[] {
  const parts = id.split("-")
  const base = parts[0]
  if (base !== "zh") return [id, base]
  const rest = parts.slice(1)
  const traditional =
    rest.includes("hant") || (!rest.includes("hans") && rest.some(r => r === "tw" || r === "hk" || r === "mo"))
  return [id, traditional ? "zh-tw" : "zh-cn", base]
}
