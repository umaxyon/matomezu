// 韓国語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { KO_ART } from "./art"
import { KO_AWS_ICONS } from "./aws-icons"
import { KO_BASE } from "./base"
import { KO_BOX } from "./box"
import { KO_BUNDLED_IMAGE } from "./bundled-image"
import { KO_CLASS_ER } from "./class-er"
import { KO_CONTROL_CENTER } from "./control-center"
import { KO_CORE } from "./core"
import { KO_DATA } from "./data"
import { KO_DIR } from "./dir"
import { KO_DRAWING } from "./drawing"
import { KO_EMOJI } from "./emoji"
import { KO_FAVORITES } from "./favorites"
import { KO_FLOWCHART } from "./flowchart"
import { KO_HTML } from "./html"
import { KO_IMAGE } from "./image"
import { kit } from "./kit"
import { KO_LINE } from "./line"
import { KO_LIST } from "./list"
import { KO_MANUAL } from "./manual"
import { KO_MARKDOWN } from "./markdown"
import { KO_NETWORK } from "./network"
import { KO_PAPER } from "./paper"
import { KO_PROJECT_GLOSSARY } from "./project-glossary"
import { KO_QUESTION } from "./question"
import { KO_RATING } from "./rating"
import { KO_RELEASE_NOTES } from "./release-notes"
import { KO_SCRAP } from "./scrap"
import { KO_SERVICE_ICON } from "./service-icon"
import { KO_SHAPE } from "./shape"
import { KO_SLIDE } from "./slide"
import { KO_SLIDE_PAGE } from "./slide-page"
import { KO_TASKBOARD } from "./taskboard"
import { KO_TOUR } from "./tour"
import { KO_TREE } from "./tree"
import { KO_WORKFLOW } from "./workflow"
import { KO_WORKROOM_NOTE } from "./workroom-note"

// 韓国語の訳（文言の鍵 → 訳）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
const MESSAGES: Readonly<Partial<Record<MessageKey, string>>> = {
  ...KO_CORE,
  ...KO_BASE,
  ...KO_CONTROL_CENTER,
  ...KO_PAPER,
  ...KO_BOX,
  ...KO_LIST,
  ...KO_LINE,
  ...KO_CLASS_ER,
  ...KO_SHAPE,
  ...KO_ART,
  ...KO_SERVICE_ICON,
  ...KO_AWS_ICONS,
  ...KO_RATING,
  ...KO_SCRAP,
  ...KO_SLIDE,
  ...KO_DRAWING,
  ...KO_FLOWCHART,
  ...KO_TREE,
  ...KO_DIR,
  ...KO_MARKDOWN,
  ...KO_HTML,
  ...KO_QUESTION,
  ...KO_SLIDE_PAGE,
  ...KO_BUNDLED_IMAGE,
  ...KO_IMAGE,
  ...KO_DATA,
  ...KO_RELEASE_NOTES,
  ...KO_WORKROOM_NOTE,
  ...KO_MANUAL,
  ...KO_PROJECT_GLOSSARY,
  ...KO_WORKFLOW,
  ...KO_TASKBOARD,
  ...KO_NETWORK,
  ...KO_EMOJI,
  ...KO_TOUR,
  ...KO_FAVORITES,
  [kit.message("Korean")]: "한국어",
  [kit.message("Shows the screen in Korean")]: "화면을 한국어로 표시",
  "@matomezu/language-de:German": "독일어",
  "@matomezu/language-de:Shows the screen in German": "화면을 독일어로 표시",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "중국어(간체)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "화면을 중국어 간체로 표시",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "중국어(번체)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "화면을 중국어 번체로 표시",
  "@matomezu/language-fr:French": "프랑스어",
  "@matomezu/language-fr:Shows the screen in French": "화면을 프랑스어로 표시",
  "@matomezu/language-es:Spanish": "스페인어",
  "@matomezu/language-es:Shows the screen in Spanish": "화면을 스페인어로 표시",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "포르투갈어(브라질)",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese": "화면을 브라질 포르투갈어로 표시",
}

// 韓国語の言語パック
const KOREAN = kit.defineLanguagePack({ lang: "ko", name: "한국어", messages: MESSAGES })

export const LANGUAGE_KO_PLUGIN = defineBuiltin(
  kit.plugin({ title: "Korean", description: "Shows the screen in Korean", languages: [KOREAN] }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
