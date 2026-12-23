// 韓国語のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { KO_FOLDER_NAMES } from "./folder-names"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明・システムフォルダの名前の訳を持つ、韓国語の言語パックのプラグイン
export function koreanPlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("Korean")]: "한국어",
    [kit.message("Shows the screen in Korean")]: "화면을 한국어로 표시",
    ...KO_FOLDER_NAMES,
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "ko",
    name: "한국어",
    messages,
  })
  return defineBuiltin(kit.plugin({ title: "Korean", description: "Shows the screen in Korean", languages: [pack] }))
}
