// 中国語（繁体字）のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { ZH_TW_FOLDER_NAMES } from "./folder-names"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明・システムフォルダの名前の訳を持つ、中国語（繁体字）の言語パックのプラグイン
export function traditionalChinesePlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("Chinese (Traditional)")]: "繁體中文",
    [kit.message("Shows the screen in Traditional Chinese")]: "以繁體中文顯示畫面",
    ...ZH_TW_FOLDER_NAMES,
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "zh-TW",
    name: "繁體中文",
    messages,
    // 日本語の字体（スキンの字体）より前に置き、漢字を繁体字の字形で出す（Windows・macOS・Linux の順）
    screenFonts: ["Microsoft JhengHei UI", "PingFang TC", "Noto Sans CJK TC", "Noto Sans TC"],
    alsoFor: ["zh-Hant", "zh-HK", "zh-MO"],
  })
  return defineBuiltin(
    kit.plugin({
      title: "Chinese (Traditional)",
      description: "Shows the screen in Traditional Chinese",
      languages: [pack],
    }),
  )
}
