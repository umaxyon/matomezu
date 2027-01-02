// ドイツ語の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、ドイツ語で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { DE_ART } from "./art"
import { DE_AWS_ICONS } from "./aws-icons"
import { DE_BASE } from "./base"
import { DE_BIRD } from "./bird"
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
import { DE_LINE } from "./line"
import { DE_LIST } from "./list"
import { DE_MANUAL } from "./manual"
import { DE_MARKDOWN } from "./markdown"
import { DE_MODEL_TRIAL } from "./model-trial"
import { DE_NETWORK } from "./network"
import { DE_PAPER } from "./paper"
import { DE_PROJECT_GLOSSARY } from "./project-glossary"
import { DE_QUESTION } from "./question"
import { DE_RATING } from "./rating"
import { DE_RELEASE_NOTES } from "./release-notes"
import { DE_SCRAP } from "./scrap"
import { DE_SEQUENCE } from "./sequence"
import { DE_SERVICE_ICON } from "./service-icon"
import { DE_SHAPE } from "./shape"
import { DE_SLIDE } from "./slide"
import { DE_SLIDE_PAGE } from "./slide-page"
import { DE_TASKBOARD } from "./taskboard"
import { DE_TOUR } from "./tour"
import { DE_TREE } from "./tree"
import { DE_WORKFLOW } from "./workflow"
import { DE_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const DE_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...DE_CORE,
  ...DE_BASE,
  ...DE_BIRD,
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
  ...DE_SEQUENCE,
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
  ...DE_MODEL_TRIAL,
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
  "@matomezu/language-vi:Vietnamese": "Vietnamesisch",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "Zeigt den Bildschirm auf Vietnamesisch",
  "@matomezu/language-it:Italian": "Italienisch",
  "@matomezu/language-it:Shows the screen in Italian": "Zeigt den Bildschirm auf Italienisch",
}
