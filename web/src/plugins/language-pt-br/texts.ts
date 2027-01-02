// ポルトガル語（ブラジル）の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、ポルトガル語（ブラジル）で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { PT_BR_ART } from "./art"
import { PT_BR_AWS_ICONS } from "./aws-icons"
import { PT_BR_BASE } from "./base"
import { PT_BR_BIRD } from "./bird"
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
import { PT_BR_LINE } from "./line"
import { PT_BR_LIST } from "./list"
import { PT_BR_MANUAL } from "./manual"
import { PT_BR_MARKDOWN } from "./markdown"
import { PT_BR_MODEL_TRIAL } from "./model-trial"
import { PT_BR_NETWORK } from "./network"
import { PT_BR_PAPER } from "./paper"
import { PT_BR_PROJECT_GLOSSARY } from "./project-glossary"
import { PT_BR_QUESTION } from "./question"
import { PT_BR_RATING } from "./rating"
import { PT_BR_RELEASE_NOTES } from "./release-notes"
import { PT_BR_SCRAP } from "./scrap"
import { PT_BR_SEQUENCE } from "./sequence"
import { PT_BR_SERVICE_ICON } from "./service-icon"
import { PT_BR_SHAPE } from "./shape"
import { PT_BR_SLIDE } from "./slide"
import { PT_BR_SLIDE_PAGE } from "./slide-page"
import { PT_BR_TASKBOARD } from "./taskboard"
import { PT_BR_TOUR } from "./tour"
import { PT_BR_TREE } from "./tree"
import { PT_BR_WORKFLOW } from "./workflow"
import { PT_BR_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const PT_BR_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...PT_BR_CORE,
  ...PT_BR_BASE,
  ...PT_BR_BIRD,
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
  ...PT_BR_SEQUENCE,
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
  ...PT_BR_MODEL_TRIAL,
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
  "@matomezu/language-vi:Vietnamese": "Vietnamita",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "Mostra a tela em vietnamita",
  "@matomezu/language-it:Italian": "Italiano",
  "@matomezu/language-it:Shows the screen in Italian": "Mostra a tela em italiano",
}
