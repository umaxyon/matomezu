// 中国語（簡体字）のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { ZH_CN_FOLDER_NAMES } from "./folder-names"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明・システムフォルダの名前の訳を持つ、中国語（簡体字）の言語パックのプラグイン
export function simplifiedChinesePlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("Chinese (Simplified)")]: "简体中文",
    [kit.message("Shows the screen in Simplified Chinese")]: "以简体中文显示界面",
    ...ZH_CN_FOLDER_NAMES,
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "zh-CN",
    name: "简体中文",
    messages,
    // 日本語の字体（スキンの字体）より前に置き、漢字を簡体字の字形で出す（Windows・macOS・Linux の順）
    screenFonts: ["Microsoft YaHei UI", "PingFang SC", "Noto Sans CJK SC", "Noto Sans SC"],
    alsoFor: ["zh", "zh-Hans", "zh-SG"],
  })
  return defineBuiltin(
    kit.plugin({
      title: "Chinese (Simplified)",
      description: "Shows the screen in Simplified Chinese",
      languages: [pack],
    }),
  )
}
