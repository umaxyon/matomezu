// 中国語（繁体字）の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、中国語（繁体字）で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { ZH_TW_ART } from "./art"
import { ZH_TW_AWS_ICONS } from "./aws-icons"
import { ZH_TW_BASE } from "./base"
import { ZH_TW_BIRD } from "./bird"
import { ZH_TW_BOX } from "./box"
import { ZH_TW_BUNDLED_IMAGE } from "./bundled-image"
import { ZH_TW_CLASS_ER } from "./class-er"
import { ZH_TW_CONTROL_CENTER } from "./control-center"
import { ZH_TW_CORE } from "./core"
import { ZH_TW_DATA } from "./data"
import { ZH_TW_DIR } from "./dir"
import { ZH_TW_DRAWING } from "./drawing"
import { ZH_TW_EMOJI } from "./emoji"
import { ZH_TW_FAVORITES } from "./favorites"
import { ZH_TW_FLOWCHART } from "./flowchart"
import { ZH_TW_HTML } from "./html"
import { ZH_TW_IMAGE } from "./image"
import { ZH_TW_LINE } from "./line"
import { ZH_TW_LIST } from "./list"
import { ZH_TW_MANUAL } from "./manual"
import { ZH_TW_MARKDOWN } from "./markdown"
import { ZH_TW_MODEL_TRIAL } from "./model-trial"
import { ZH_TW_NETWORK } from "./network"
import { ZH_TW_PAPER } from "./paper"
import { ZH_TW_PROJECT_GLOSSARY } from "./project-glossary"
import { ZH_TW_QUESTION } from "./question"
import { ZH_TW_RATING } from "./rating"
import { ZH_TW_RELEASE_NOTES } from "./release-notes"
import { ZH_TW_SCRAP } from "./scrap"
import { ZH_TW_SEQUENCE } from "./sequence"
import { ZH_TW_SERVICE_ICON } from "./service-icon"
import { ZH_TW_SHAPE } from "./shape"
import { ZH_TW_SLIDE } from "./slide"
import { ZH_TW_SLIDE_PAGE } from "./slide-page"
import { ZH_TW_TASKBOARD } from "./taskboard"
import { ZH_TW_TOUR } from "./tour"
import { ZH_TW_TREE } from "./tree"
import { ZH_TW_WORKFLOW } from "./workflow"
import { ZH_TW_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const ZH_TW_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...ZH_TW_CORE,
  ...ZH_TW_BASE,
  ...ZH_TW_BIRD,
  ...ZH_TW_CONTROL_CENTER,
  ...ZH_TW_PAPER,
  ...ZH_TW_BOX,
  ...ZH_TW_LIST,
  ...ZH_TW_LINE,
  ...ZH_TW_CLASS_ER,
  ...ZH_TW_SHAPE,
  ...ZH_TW_ART,
  ...ZH_TW_SERVICE_ICON,
  ...ZH_TW_AWS_ICONS,
  ...ZH_TW_RATING,
  ...ZH_TW_SCRAP,
  ...ZH_TW_SLIDE,
  ...ZH_TW_DRAWING,
  ...ZH_TW_FLOWCHART,
  ...ZH_TW_TREE,
  ...ZH_TW_SEQUENCE,
  ...ZH_TW_DIR,
  ...ZH_TW_MARKDOWN,
  ...ZH_TW_HTML,
  ...ZH_TW_QUESTION,
  ...ZH_TW_SLIDE_PAGE,
  ...ZH_TW_BUNDLED_IMAGE,
  ...ZH_TW_IMAGE,
  ...ZH_TW_DATA,
  ...ZH_TW_RELEASE_NOTES,
  ...ZH_TW_WORKROOM_NOTE,
  ...ZH_TW_MANUAL,
  ...ZH_TW_PROJECT_GLOSSARY,
  ...ZH_TW_WORKFLOW,
  ...ZH_TW_TASKBOARD,
  ...ZH_TW_NETWORK,
  ...ZH_TW_EMOJI,
  ...ZH_TW_TOUR,
  ...ZH_TW_FAVORITES,
  ...ZH_TW_MODEL_TRIAL,
  "@matomezu/language-de:German": "德語",
  "@matomezu/language-ko:Korean": "韓語",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "簡體中文",
  "@matomezu/language-de:Shows the screen in German": "以德語顯示畫面",
  "@matomezu/language-ko:Shows the screen in Korean": "以韓語顯示畫面",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "以簡體中文顯示畫面",
  "@matomezu/language-fr:French": "法語",
  "@matomezu/language-fr:Shows the screen in French": "以法語顯示畫面",
  "@matomezu/language-es:Spanish": "西班牙語",
  "@matomezu/language-es:Shows the screen in Spanish": "以西班牙語顯示畫面",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "葡萄牙文（巴西）",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese": "以巴西葡萄牙文顯示畫面",
  "@matomezu/language-vi:Vietnamese": "越南文",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "以越南文顯示畫面",
  "@matomezu/language-it:Italian": "義大利文",
  "@matomezu/language-it:Shows the screen in Italian": "以義大利文顯示畫面",
}
