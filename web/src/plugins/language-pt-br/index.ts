// ポルトガル語（ブラジル）のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { PT_BR_ART } from "./art"
import { PT_BR_AWS_ICONS } from "./aws-icons"
import { PT_BR_BASE } from "./base"
import { PT_BR_BOX } from "./box"
import { PT_BR_BUNDLED_IMAGE } from "./bundled-image"
import { PT_BR_CLASS_ER } from "./class-er"
import { PT_BR_CONTROL_CENTER } from "./control-center"
import { PT_BR_CORE } from "./core"
import { PT_BR_DATA } from "./data"
import { PT_BR_DIR } from "./dir"
import { PT_BR_DRAWING } from "./drawing"
import { PT_BR_EMOJI } from "./emoji"
import { PT_BR_FAVORITES } from "./favorites"
import { PT_BR_FLOWCHART } from "./flowchart"
import { PT_BR_HTML } from "./html"
import { PT_BR_IMAGE } from "./image"
import { kit } from "./kit"
import { PT_BR_LINE } from "./line"
import { PT_BR_LIST } from "./list"
import { PT_BR_MANUAL } from "./manual"
import { PT_BR_MARKDOWN } from "./markdown"
import { PT_BR_NETWORK } from "./network"
import { PT_BR_PAPER } from "./paper"
import { PT_BR_PROJECT_GLOSSARY } from "./project-glossary"
import { PT_BR_QUESTION } from "./question"
import { PT_BR_RATING } from "./rating"
import { PT_BR_RELEASE_NOTES } from "./release-notes"
import { PT_BR_SCRAP } from "./scrap"
import { PT_BR_SERVICE_ICON } from "./service-icon"
import { PT_BR_SHAPE } from "./shape"
import { PT_BR_SLIDE } from "./slide"
import { PT_BR_SLIDE_PAGE } from "./slide-page"
import { PT_BR_TASKBOARD } from "./taskboard"
import { PT_BR_TOUR } from "./tour"
import { PT_BR_TREE } from "./tree"
import { PT_BR_WORKFLOW } from "./workflow"
import { PT_BR_WORKROOM_NOTE } from "./workroom-note"

// ポルトガル語（ブラジル）の訳（文言の鍵 → 訳）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
const MESSAGES: Readonly<Partial<Record<MessageKey, string>>> = {
  ...PT_BR_CORE,
  ...PT_BR_BASE,
  ...PT_BR_CONTROL_CENTER,
  ...PT_BR_PAPER,
  ...PT_BR_BOX,
  ...PT_BR_LIST,
  ...PT_BR_LINE,
  ...PT_BR_CLASS_ER,
  ...PT_BR_SHAPE,
  ...PT_BR_ART,
  ...PT_BR_SERVICE_ICON,
  ...PT_BR_AWS_ICONS,
  ...PT_BR_RATING,
  ...PT_BR_SCRAP,
  ...PT_BR_SLIDE,
  ...PT_BR_DRAWING,
  ...PT_BR_FLOWCHART,
  ...PT_BR_TREE,
  ...PT_BR_DIR,
  ...PT_BR_MARKDOWN,
  ...PT_BR_HTML,
  ...PT_BR_QUESTION,
  ...PT_BR_SLIDE_PAGE,
  ...PT_BR_BUNDLED_IMAGE,
  ...PT_BR_IMAGE,
  ...PT_BR_DATA,
  ...PT_BR_RELEASE_NOTES,
  ...PT_BR_WORKROOM_NOTE,
  ...PT_BR_MANUAL,
  ...PT_BR_PROJECT_GLOSSARY,
  ...PT_BR_WORKFLOW,
  ...PT_BR_TASKBOARD,
  ...PT_BR_NETWORK,
  ...PT_BR_EMOJI,
  ...PT_BR_TOUR,
  ...PT_BR_FAVORITES,
  [kit.message("Portuguese (Brazil)")]: "Português (Brasil)",
  [kit.message("Shows the screen in Brazilian Portuguese")]: "Mostra a tela em português do Brasil",
  "@matomezu/language-de:German": "Alemão",
  "@matomezu/language-de:Shows the screen in German": "Mostra a tela em alemão",
  "@matomezu/language-ko:Korean": "Coreano",
  "@matomezu/language-ko:Shows the screen in Korean": "Mostra a tela em coreano",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "Chinês (simplificado)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "Mostra a tela em chinês simplificado",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "Chinês (tradicional)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "Mostra a tela em chinês tradicional",
  "@matomezu/language-fr:French": "Francês",
  "@matomezu/language-fr:Shows the screen in French": "Mostra a tela em francês",
  "@matomezu/language-es:Spanish": "Espanhol",
  "@matomezu/language-es:Shows the screen in Spanish": "Mostra a tela em espanhol",
}

// ポルトガル語（ブラジル）の言語パック。ブラジル以外のポルトガル語のブラウザも、英語でなくこの言語で開く
const BRAZILIAN_PORTUGUESE = kit.defineLanguagePack({
  lang: "pt-BR",
  name: "Português (Brasil)",
  messages: MESSAGES,
  alsoFor: ["pt"],
})

export const LANGUAGE_PT_BR_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Portuguese (Brazil)",
    description: "Shows the screen in Brazilian Portuguese",
    languages: [BRAZILIAN_PORTUGUESE],
  }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
