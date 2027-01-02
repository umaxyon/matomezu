// スペイン語の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、スペイン語で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { ES_ART } from "./art"
import { ES_AWS_ICONS } from "./aws-icons"
import { ES_BASE } from "./base"
import { ES_BIRD } from "./bird"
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
import { ES_LINE } from "./line"
import { ES_LIST } from "./list"
import { ES_MANUAL } from "./manual"
import { ES_MARKDOWN } from "./markdown"
import { ES_MODEL_TRIAL } from "./model-trial"
import { ES_NETWORK } from "./network"
import { ES_PAPER } from "./paper"
import { ES_PROJECT_GLOSSARY } from "./project-glossary"
import { ES_QUESTION } from "./question"
import { ES_RATING } from "./rating"
import { ES_RELEASE_NOTES } from "./release-notes"
import { ES_SCRAP } from "./scrap"
import { ES_SEQUENCE } from "./sequence"
import { ES_SERVICE_ICON } from "./service-icon"
import { ES_SHAPE } from "./shape"
import { ES_SLIDE } from "./slide"
import { ES_SLIDE_PAGE } from "./slide-page"
import { ES_TASKBOARD } from "./taskboard"
import { ES_TOUR } from "./tour"
import { ES_TREE } from "./tree"
import { ES_WORKFLOW } from "./workflow"
import { ES_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const ES_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...ES_CORE,
  ...ES_BASE,
  ...ES_BIRD,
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
  ...ES_SEQUENCE,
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
  ...ES_MODEL_TRIAL,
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
  "@matomezu/language-vi:Vietnamese": "Vietnamita",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "Muestra la pantalla en vietnamita",
  "@matomezu/language-it:Italian": "Italiano",
  "@matomezu/language-it:Shows the screen in Italian": "Muestra la pantalla en italiano",
}
