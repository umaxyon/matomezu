// フランス語のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { FR_FOLDER_NAMES } from "./folder-names"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明・システムフォルダの名前の訳を持つ、フランス語の言語パックのプラグイン
export function frenchPlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("French")]: "Français",
    [kit.message("Shows the screen in French")]: "Affiche l'écran en français",
    ...FR_FOLDER_NAMES,
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "fr",
    name: "Français",
    messages,
  })
  return defineBuiltin(kit.plugin({ title: "French", description: "Shows the screen in French", languages: [pack] }))
}
