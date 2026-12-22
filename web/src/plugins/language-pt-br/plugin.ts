// ポルトガル語（ブラジル）のプラグインの形。訳は受け取る（index.ts は全部の訳を入れ、画面の ui.ts は使うときに読み込んで入れる）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { kit } from "./kit"

// 訳 texts と、このプラグインの名前と説明の訳を持つ、ポルトガル語（ブラジル）の言語パックのプラグイン。ブラジル以外のポルトガル語のブラウザも、英語でなくこの言語で開く
export function brazilianPortuguesePlugin(texts: Readonly<Partial<Record<MessageKey, string>>>) {
  const messages: Readonly<Partial<Record<MessageKey, string>>> = {
    [kit.message("Portuguese (Brazil)")]: "Português (Brasil)",
    [kit.message("Shows the screen in Brazilian Portuguese")]: "Mostra a tela em português do Brasil",
    ...texts,
  }
  const pack = kit.defineLanguagePack({
    lang: "pt-BR",
    name: "Português (Brasil)",
    messages,
    alsoFor: ["pt"],
  })
  return defineBuiltin(
    kit.plugin({
      title: "Portuguese (Brazil)",
      description: "Shows the screen in Brazilian Portuguese",
      languages: [pack],
    }),
  )
}
