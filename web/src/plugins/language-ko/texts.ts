// 韓国語の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、韓国語で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { KO_ART } from "./art"
import { KO_AWS_ICONS } from "./aws-icons"
import { KO_BASE } from "./base"
import { KO_BIRD } from "./bird"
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
import { KO_LINE } from "./line"
import { KO_LIST } from "./list"
import { KO_MANUAL } from "./manual"
import { KO_MARKDOWN } from "./markdown"
import { KO_MODEL_TRIAL } from "./model-trial"
import { KO_NETWORK } from "./network"
import { KO_PAPER } from "./paper"
import { KO_PROJECT_GLOSSARY } from "./project-glossary"
import { KO_QUESTION } from "./question"
import { KO_RATING } from "./rating"
import { KO_RELEASE_NOTES } from "./release-notes"
import { KO_SCRAP } from "./scrap"
import { KO_SEQUENCE } from "./sequence"
import { KO_SERVICE_ICON } from "./service-icon"
import { KO_SHAPE } from "./shape"
import { KO_SLIDE } from "./slide"
import { KO_SLIDE_PAGE } from "./slide-page"
import { KO_TASKBOARD } from "./taskboard"
import { KO_TOUR } from "./tour"
import { KO_TREE } from "./tree"
import { KO_WORKFLOW } from "./workflow"
import { KO_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const KO_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...KO_CORE,
  ...KO_BASE,
  ...KO_BIRD,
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
  ...KO_SEQUENCE,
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
  ...KO_MODEL_TRIAL,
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
  "@matomezu/language-vi:Vietnamese": "베트남어",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "화면을 베트남어로 표시",
  "@matomezu/language-it:Italian": "이탈리아어",
  "@matomezu/language-it:Shows the screen in Italian": "화면을 이탈리아어로 표시",
}
