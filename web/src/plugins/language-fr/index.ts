// フランス語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { FR_ART } from "./art"
import { FR_AWS_ICONS } from "./aws-icons"
import { FR_BASE } from "./base"
import { FR_BOX } from "./box"
import { FR_BUNDLED_IMAGE } from "./bundled-image"
import { FR_CLASS_ER } from "./class-er"
import { FR_CONTROL_CENTER } from "./control-center"
import { FR_CORE } from "./core"
import { FR_DATA } from "./data"
import { FR_DIR } from "./dir"
import { FR_DRAWING } from "./drawing"
import { FR_EMOJI } from "./emoji"
import { FR_FAVORITES } from "./favorites"
import { FR_FLOWCHART } from "./flowchart"
import { FR_HTML } from "./html"
import { FR_IMAGE } from "./image"
import { kit } from "./kit"
import { FR_LINE } from "./line"
import { FR_LIST } from "./list"
import { FR_MANUAL } from "./manual"
import { FR_MARKDOWN } from "./markdown"
import { FR_NETWORK } from "./network"
import { FR_PAPER } from "./paper"
import { FR_PROJECT_GLOSSARY } from "./project-glossary"
import { FR_QUESTION } from "./question"
import { FR_RATING } from "./rating"
import { FR_RELEASE_NOTES } from "./release-notes"
import { FR_SCRAP } from "./scrap"
import { FR_SERVICE_ICON } from "./service-icon"
import { FR_SHAPE } from "./shape"
import { FR_SLIDE } from "./slide"
import { FR_SLIDE_PAGE } from "./slide-page"
import { FR_TASKBOARD } from "./taskboard"
import { FR_TOUR } from "./tour"
import { FR_TREE } from "./tree"
import { FR_WORKFLOW } from "./workflow"
import { FR_WORKROOM_NOTE } from "./workroom-note"

// フランス語の訳（文言の鍵 → 訳）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
const MESSAGES: Readonly<Partial<Record<MessageKey, string>>> = {
  ...FR_CORE,
  ...FR_BASE,
  ...FR_CONTROL_CENTER,
  ...FR_PAPER,
  ...FR_BOX,
  ...FR_LIST,
  ...FR_LINE,
  ...FR_CLASS_ER,
  ...FR_SHAPE,
  ...FR_ART,
  ...FR_SERVICE_ICON,
  ...FR_AWS_ICONS,
  ...FR_RATING,
  ...FR_SCRAP,
  ...FR_SLIDE,
  ...FR_DRAWING,
  ...FR_FLOWCHART,
  ...FR_TREE,
  ...FR_DIR,
  ...FR_MARKDOWN,
  ...FR_HTML,
  ...FR_QUESTION,
  ...FR_SLIDE_PAGE,
  ...FR_BUNDLED_IMAGE,
  ...FR_IMAGE,
  ...FR_DATA,
  ...FR_RELEASE_NOTES,
  ...FR_WORKROOM_NOTE,
  ...FR_MANUAL,
  ...FR_PROJECT_GLOSSARY,
  ...FR_WORKFLOW,
  ...FR_TASKBOARD,
  ...FR_NETWORK,
  ...FR_EMOJI,
  ...FR_TOUR,
  ...FR_FAVORITES,
  [kit.message("French")]: "Français",
  [kit.message("Shows the screen in French")]: "Affiche l'écran en français",
  "@matomezu/language-de:German": "Allemand",
  "@matomezu/language-de:Shows the screen in German": "Affiche l'écran en allemand",
  "@matomezu/language-ko:Korean": "Coréen",
  "@matomezu/language-ko:Shows the screen in Korean": "Affiche l'écran en coréen",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "Chinois (simplifié)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "Affiche l'écran en chinois simplifié",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "Chinois (traditionnel)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "Affiche l'écran en chinois traditionnel",
  "@matomezu/language-es:Spanish": "Espagnol",
  "@matomezu/language-es:Shows the screen in Spanish": "Affiche l'écran en espagnol",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "Portugais (Brésil)",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese": "Affiche l'écran en portugais du Brésil",
}

// フランス語の言語パック
const FRENCH = kit.defineLanguagePack({ lang: "fr", name: "Français", messages: MESSAGES })

export const LANGUAGE_FR_PLUGIN = defineBuiltin(
  kit.plugin({ title: "French", description: "Shows the screen in French", languages: [FRENCH] }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
