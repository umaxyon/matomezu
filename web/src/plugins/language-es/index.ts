// スペイン語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { ES_ART } from "./art"
import { ES_AWS_ICONS } from "./aws-icons"
import { ES_BASE } from "./base"
import { ES_BOX } from "./box"
import { ES_BUNDLED_IMAGE } from "./bundled-image"
import { ES_CLASS_ER } from "./class-er"
import { ES_CONTROL_CENTER } from "./control-center"
import { ES_CORE } from "./core"
import { ES_DATA } from "./data"
import { ES_DIR } from "./dir"
import { ES_DRAWING } from "./drawing"
import { ES_EMOJI } from "./emoji"
import { ES_FAVORITES } from "./favorites"
import { ES_FLOWCHART } from "./flowchart"
import { ES_HTML } from "./html"
import { ES_IMAGE } from "./image"
import { kit } from "./kit"
import { ES_LINE } from "./line"
import { ES_LIST } from "./list"
import { ES_MANUAL } from "./manual"
import { ES_MARKDOWN } from "./markdown"
import { ES_NETWORK } from "./network"
import { ES_PAPER } from "./paper"
import { ES_PROJECT_GLOSSARY } from "./project-glossary"
import { ES_QUESTION } from "./question"
import { ES_RATING } from "./rating"
import { ES_RELEASE_NOTES } from "./release-notes"
import { ES_SCRAP } from "./scrap"
import { ES_SERVICE_ICON } from "./service-icon"
import { ES_SHAPE } from "./shape"
import { ES_SLIDE } from "./slide"
import { ES_SLIDE_PAGE } from "./slide-page"
import { ES_TASKBOARD } from "./taskboard"
import { ES_TOUR } from "./tour"
import { ES_TREE } from "./tree"
import { ES_WORKFLOW } from "./workflow"
import { ES_WORKROOM_NOTE } from "./workroom-note"

// スペイン語の訳（文言の鍵 → 訳）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
const MESSAGES: Readonly<Partial<Record<MessageKey, string>>> = {
  ...ES_CORE,
  ...ES_BASE,
  ...ES_CONTROL_CENTER,
  ...ES_PAPER,
  ...ES_BOX,
  ...ES_LIST,
  ...ES_LINE,
  ...ES_CLASS_ER,
  ...ES_SHAPE,
  ...ES_ART,
  ...ES_SERVICE_ICON,
  ...ES_AWS_ICONS,
  ...ES_RATING,
  ...ES_SCRAP,
  ...ES_SLIDE,
  ...ES_DRAWING,
  ...ES_FLOWCHART,
  ...ES_TREE,
  ...ES_DIR,
  ...ES_MARKDOWN,
  ...ES_HTML,
  ...ES_QUESTION,
  ...ES_SLIDE_PAGE,
  ...ES_BUNDLED_IMAGE,
  ...ES_IMAGE,
  ...ES_DATA,
  ...ES_RELEASE_NOTES,
  ...ES_WORKROOM_NOTE,
  ...ES_MANUAL,
  ...ES_PROJECT_GLOSSARY,
  ...ES_WORKFLOW,
  ...ES_TASKBOARD,
  ...ES_NETWORK,
  ...ES_EMOJI,
  ...ES_TOUR,
  ...ES_FAVORITES,
  [kit.message("Spanish")]: "Español",
  [kit.message("Shows the screen in Spanish")]: "Muestra la pantalla en español",
  "@matomezu/language-de:German": "Alemán",
  "@matomezu/language-de:Shows the screen in German": "Muestra la pantalla en alemán",
  "@matomezu/language-ko:Korean": "Coreano",
  "@matomezu/language-ko:Shows the screen in Korean": "Muestra la pantalla en coreano",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "Chino (simplificado)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "Muestra la pantalla en chino simplificado",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "Chino (tradicional)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "Muestra la pantalla en chino tradicional",
  "@matomezu/language-fr:French": "Francés",
  "@matomezu/language-fr:Shows the screen in French": "Muestra la pantalla en francés",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "Portugués (Brasil)",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese": "Muestra la pantalla en portugués de Brasil",
}

// スペイン語の言語パック
const SPANISH = kit.defineLanguagePack({ lang: "es", name: "Español", messages: MESSAGES })

export const LANGUAGE_ES_PLUGIN = defineBuiltin(
  kit.plugin({ title: "Spanish", description: "Shows the screen in Spanish", languages: [SPANISH] }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
