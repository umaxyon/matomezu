// 窓を開く言語: インスタンスを作る前に、読み込む訳を選ぶために決める（インスタンスが決める言語と同じ）

import type { SettingDef } from "../core/def/setting"
import { detectLang, type Lang, langTagsOf } from "../core/i18n/i18n"
import { LANGUAGES, type LanguagePackDef } from "../core/i18n/messages"
import { restoreSettings } from "../core/settings"

// プラグインの、言語を決めるのに読む部品
interface Packed {
  languages?: readonly LanguagePackDef[]
  userSettings?: readonly SettingDef[]
}

// プラグイン plugins（部品まで組む物だけ）のインスタンスを、利用者の設定 settings で開く言語。設定で選んだ言語パックの言語か、無ければ好む言語 preferred から決める
export function openedLang(plugins: readonly object[], settings: unknown, preferred: readonly string[]): Lang {
  const packed = plugins as readonly Packed[]
  const packs = [...LANGUAGES, ...packed.flatMap(p => p.languages ?? [])]
  const setting = packed.flatMap(p => p.userSettings ?? []).find(d => d.role === "lang")
  const chosen = setting && restoreSettings(settings)[setting.id]
  return packs.find(p => p.id === chosen)?.lang ?? detectLang(preferred, langTagsOf(packs).tags)
}
