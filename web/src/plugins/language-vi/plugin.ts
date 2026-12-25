// ベトナム語のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { VI_FOLDER_NAMES } from "./folder-names"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明・システムフォルダの名前の訳を持つ、ベトナム語の言語パックのプラグイン
export function vietnamesePlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("Vietnamese")]: "Tiếng Việt",
    [kit.message("Shows the screen in Vietnamese")]: "Hiển thị màn hình bằng tiếng Việt",
    ...VI_FOLDER_NAMES,
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "vi",
    name: "Tiếng Việt",
    messages,
    // 日本語の Windows の字体（Yu Gothic UI・Meiryo）は声調の印の付いた字を持たず、1 つの語の中で字体が混ざるので、持つ字体をスキンの字体より前に置く
    screenFonts: ["Segoe UI"],
  })
  return defineBuiltin(
    kit.plugin({ title: "Vietnamese", description: "Shows the screen in Vietnamese", languages: [pack] }),
  )
}
