// ベトナム語の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、ベトナム語で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { VI_ART } from "./art"
import { VI_AWS_ICONS } from "./aws-icons"
import { VI_BASE } from "./base"
import { VI_BIRD } from "./bird"
import { VI_BOX } from "./box"
import { VI_BUNDLED_IMAGE } from "./bundled-image"
import { VI_CLASS_ER } from "./class-er"
import { VI_CONTROL_CENTER } from "./control-center"
import { VI_CORE } from "./core"
import { VI_DATA } from "./data"
import { VI_DIR } from "./dir"
import { VI_DRAWING } from "./drawing"
import { VI_EMOJI } from "./emoji"
import { VI_FAVORITES } from "./favorites"
import { VI_FLOWCHART } from "./flowchart"
import { VI_HTML } from "./html"
import { VI_IMAGE } from "./image"
import { VI_LINE } from "./line"
import { VI_LIST } from "./list"
import { VI_MANUAL } from "./manual"
import { VI_MARKDOWN } from "./markdown"
import { VI_MODEL_TRIAL } from "./model-trial"
import { VI_NETWORK } from "./network"
import { VI_PAPER } from "./paper"
import { VI_PROJECT_GLOSSARY } from "./project-glossary"
import { VI_QUESTION } from "./question"
import { VI_RATING } from "./rating"
import { VI_RELEASE_NOTES } from "./release-notes"
import { VI_SCRAP } from "./scrap"
import { VI_SEQUENCE } from "./sequence"
import { VI_SERVICE_ICON } from "./service-icon"
import { VI_SHAPE } from "./shape"
import { VI_SLIDE } from "./slide"
import { VI_SLIDE_PAGE } from "./slide-page"
import { VI_TASKBOARD } from "./taskboard"
import { VI_TOUR } from "./tour"
import { VI_TREE } from "./tree"
import { VI_WORKFLOW } from "./workflow"
import { VI_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const VI_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...VI_CORE,
  ...VI_BASE,
  ...VI_BIRD,
  ...VI_CONTROL_CENTER,
  ...VI_PAPER,
  ...VI_BOX,
  ...VI_LIST,
  ...VI_LINE,
  ...VI_CLASS_ER,
  ...VI_SHAPE,
  ...VI_ART,
  ...VI_SERVICE_ICON,
  ...VI_AWS_ICONS,
  ...VI_RATING,
  ...VI_SCRAP,
  ...VI_SLIDE,
  ...VI_DRAWING,
  ...VI_FLOWCHART,
  ...VI_TREE,
  ...VI_SEQUENCE,
  ...VI_DIR,
  ...VI_MARKDOWN,
  ...VI_HTML,
  ...VI_QUESTION,
  ...VI_SLIDE_PAGE,
  ...VI_BUNDLED_IMAGE,
  ...VI_IMAGE,
  ...VI_DATA,
  ...VI_RELEASE_NOTES,
  ...VI_WORKROOM_NOTE,
  ...VI_MANUAL,
  ...VI_PROJECT_GLOSSARY,
  ...VI_WORKFLOW,
  ...VI_TASKBOARD,
  ...VI_NETWORK,
  ...VI_EMOJI,
  ...VI_TOUR,
  ...VI_FAVORITES,
  ...VI_MODEL_TRIAL,
  "@matomezu/language-de:German": "Tiếng Đức",
  "@matomezu/language-de:Shows the screen in German": "Hiển thị màn hình bằng tiếng Đức",
  "@matomezu/language-ko:Korean": "Tiếng Hàn",
  "@matomezu/language-ko:Shows the screen in Korean": "Hiển thị màn hình bằng tiếng Hàn",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "Tiếng Trung (giản thể)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "Hiển thị màn hình bằng tiếng Trung giản thể",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "Tiếng Trung (phồn thể)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "Hiển thị màn hình bằng tiếng Trung phồn thể",
  "@matomezu/language-fr:French": "Tiếng Pháp",
  "@matomezu/language-fr:Shows the screen in French": "Hiển thị màn hình bằng tiếng Pháp",
  "@matomezu/language-es:Spanish": "Tiếng Tây Ban Nha",
  "@matomezu/language-es:Shows the screen in Spanish": "Hiển thị màn hình bằng tiếng Tây Ban Nha",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "Tiếng Bồ Đào Nha (Brazil)",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese":
    "Hiển thị màn hình bằng tiếng Bồ Đào Nha (Brazil)",
  "@matomezu/language-it:Italian": "Tiếng Ý",
  "@matomezu/language-it:Shows the screen in Italian": "Hiển thị màn hình bằng tiếng Ý",
}
