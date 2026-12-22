// スペイン語のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { ES_FOLDER_NAMES } from "./folder-names"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明・システムフォルダの名前の訳を持つ、スペイン語の言語パックのプラグイン
export function spanishPlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("Spanish")]: "Español",
    [kit.message("Shows the screen in Spanish")]: "Muestra la pantalla en español",
    ...ES_FOLDER_NAMES,
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "es",
    name: "Español",
    messages,
  })
  return defineBuiltin(kit.plugin({ title: "Spanish", description: "Shows the screen in Spanish", languages: [pack] }))
}
