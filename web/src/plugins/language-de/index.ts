// ドイツ語のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { DE_ART } from "./art"
import { DE_AWS_ICONS } from "./aws-icons"
import { DE_BASE } from "./base"
import { DE_BOX } from "./box"
import { DE_BUNDLED_IMAGE } from "./bundled-image"
import { DE_CLASS_ER } from "./class-er"
import { DE_CONTROL_CENTER } from "./control-center"
import { DE_CORE } from "./core"
import { DE_DATA } from "./data"
import { DE_DIR } from "./dir"
import { DE_DRAWING } from "./drawing"
import { DE_EMOJI } from "./emoji"
import { DE_FAVORITES } from "./favorites"
import { DE_FLOWCHART } from "./flowchart"
import { DE_HTML } from "./html"
import { DE_IMAGE } from "./image"
import { kit } from "./kit"
import { DE_LINE } from "./line"
import { DE_LIST } from "./list"
import { DE_MANUAL } from "./manual"
import { DE_MARKDOWN } from "./markdown"
import { DE_NETWORK } from "./network"
import { DE_PAPER } from "./paper"
import { DE_PROJECT_GLOSSARY } from "./project-glossary"
import { DE_QUESTION } from "./question"
import { DE_RATING } from "./rating"
import { DE_RELEASE_NOTES } from "./release-notes"
import { DE_SCRAP } from "./scrap"
import { DE_SERVICE_ICON } from "./service-icon"
import { DE_SHAPE } from "./shape"
import { DE_SLIDE } from "./slide"
import { DE_SLIDE_PAGE } from "./slide-page"
import { DE_TASKBOARD } from "./taskboard"
import { DE_TOUR } from "./tour"
import { DE_TREE } from "./tree"
import { DE_WORKFLOW } from "./workflow"
import { DE_WORKROOM_NOTE } from "./workroom-note"

// ドイツ語の訳（文言の鍵 → 訳）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
const MESSAGES: Readonly<Partial<Record<MessageKey, string>>> = {
  ...DE_CORE,
  ...DE_BASE,
  ...DE_CONTROL_CENTER,
  ...DE_PAPER,
  ...DE_BOX,
  ...DE_LIST,
  ...DE_LINE,
  ...DE_CLASS_ER,
  ...DE_SHAPE,
  ...DE_ART,
  ...DE_SERVICE_ICON,
  ...DE_AWS_ICONS,
  ...DE_RATING,
  ...DE_SCRAP,
  ...DE_SLIDE,
  ...DE_DRAWING,
  ...DE_FLOWCHART,
  ...DE_TREE,
  ...DE_DIR,
  ...DE_MARKDOWN,
  ...DE_HTML,
  ...DE_QUESTION,
  ...DE_SLIDE_PAGE,
  ...DE_BUNDLED_IMAGE,
  ...DE_IMAGE,
  ...DE_DATA,
  ...DE_RELEASE_NOTES,
  ...DE_WORKROOM_NOTE,
  ...DE_MANUAL,
  ...DE_PROJECT_GLOSSARY,
  ...DE_WORKFLOW,
  ...DE_TASKBOARD,
  ...DE_NETWORK,
  ...DE_EMOJI,
  ...DE_TOUR,
  ...DE_FAVORITES,
  [kit.message("German")]: "Deutsch",
  [kit.message("Shows the screen in German")]: "Zeigt den Bildschirm auf Deutsch",
  "@matomezu/language-ko:Korean": "Koreanisch",
  "@matomezu/language-ko:Shows the screen in Korean": "Zeigt den Bildschirm auf Koreanisch",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "Chinesisch (vereinfacht)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese":
    "Zeigt den Bildschirm auf vereinfachtem Chinesisch",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "Chinesisch (traditionell)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese":
    "Zeigt den Bildschirm auf traditionellem Chinesisch",
  "@matomezu/language-fr:French": "Französisch",
  "@matomezu/language-fr:Shows the screen in French": "Zeigt den Bildschirm auf Französisch",
  "@matomezu/language-es:Spanish": "Spanisch",
  "@matomezu/language-es:Shows the screen in Spanish": "Zeigt den Bildschirm auf Spanisch",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "Portugiesisch (Brasilien)",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese":
    "Zeigt den Bildschirm auf brasilianischem Portugiesisch",
}

// ドイツ語の言語パック
const GERMAN = kit.defineLanguagePack({ lang: "de", name: "Deutsch", messages: MESSAGES })

export const LANGUAGE_DE_PLUGIN = defineBuiltin(
  kit.plugin({ title: "German", description: "Shows the screen in German", languages: [GERMAN] }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
