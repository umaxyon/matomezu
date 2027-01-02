// 中国語（簡体字）の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、中国語（簡体字）で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { ZH_CN_ART } from "./art"
import { ZH_CN_AWS_ICONS } from "./aws-icons"
import { ZH_CN_BASE } from "./base"
import { ZH_CN_BIRD } from "./bird"
import { ZH_CN_BOX } from "./box"
import { ZH_CN_BUNDLED_IMAGE } from "./bundled-image"
import { ZH_CN_CLASS_ER } from "./class-er"
import { ZH_CN_CONTROL_CENTER } from "./control-center"
import { ZH_CN_CORE } from "./core"
import { ZH_CN_DATA } from "./data"
import { ZH_CN_DIR } from "./dir"
import { ZH_CN_DRAWING } from "./drawing"
import { ZH_CN_EMOJI } from "./emoji"
import { ZH_CN_FAVORITES } from "./favorites"
import { ZH_CN_FLOWCHART } from "./flowchart"
import { ZH_CN_HTML } from "./html"
import { ZH_CN_IMAGE } from "./image"
import { ZH_CN_LINE } from "./line"
import { ZH_CN_LIST } from "./list"
import { ZH_CN_MANUAL } from "./manual"
import { ZH_CN_MARKDOWN } from "./markdown"
import { ZH_CN_MODEL_TRIAL } from "./model-trial"
import { ZH_CN_NETWORK } from "./network"
import { ZH_CN_PAPER } from "./paper"
import { ZH_CN_PROJECT_GLOSSARY } from "./project-glossary"
import { ZH_CN_QUESTION } from "./question"
import { ZH_CN_RATING } from "./rating"
import { ZH_CN_RELEASE_NOTES } from "./release-notes"
import { ZH_CN_SCRAP } from "./scrap"
import { ZH_CN_SEQUENCE } from "./sequence"
import { ZH_CN_SERVICE_ICON } from "./service-icon"
import { ZH_CN_SHAPE } from "./shape"
import { ZH_CN_SLIDE } from "./slide"
import { ZH_CN_SLIDE_PAGE } from "./slide-page"
import { ZH_CN_TASKBOARD } from "./taskboard"
import { ZH_CN_TOUR } from "./tour"
import { ZH_CN_TREE } from "./tree"
import { ZH_CN_WORKFLOW } from "./workflow"
import { ZH_CN_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const ZH_CN_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...ZH_CN_CORE,
  ...ZH_CN_BASE,
  ...ZH_CN_BIRD,
  ...ZH_CN_CONTROL_CENTER,
  ...ZH_CN_PAPER,
  ...ZH_CN_BOX,
  ...ZH_CN_LIST,
  ...ZH_CN_LINE,
  ...ZH_CN_CLASS_ER,
  ...ZH_CN_SHAPE,
  ...ZH_CN_ART,
  ...ZH_CN_SERVICE_ICON,
  ...ZH_CN_AWS_ICONS,
  ...ZH_CN_RATING,
  ...ZH_CN_SCRAP,
  ...ZH_CN_SLIDE,
  ...ZH_CN_DRAWING,
  ...ZH_CN_FLOWCHART,
  ...ZH_CN_TREE,
  ...ZH_CN_SEQUENCE,
  ...ZH_CN_DIR,
  ...ZH_CN_MARKDOWN,
  ...ZH_CN_HTML,
  ...ZH_CN_QUESTION,
  ...ZH_CN_SLIDE_PAGE,
  ...ZH_CN_BUNDLED_IMAGE,
  ...ZH_CN_IMAGE,
  ...ZH_CN_DATA,
  ...ZH_CN_RELEASE_NOTES,
  ...ZH_CN_WORKROOM_NOTE,
  ...ZH_CN_MANUAL,
  ...ZH_CN_PROJECT_GLOSSARY,
  ...ZH_CN_WORKFLOW,
  ...ZH_CN_TASKBOARD,
  ...ZH_CN_NETWORK,
  ...ZH_CN_EMOJI,
  ...ZH_CN_TOUR,
  ...ZH_CN_FAVORITES,
  ...ZH_CN_MODEL_TRIAL,
  "@matomezu/language-de:German": "德语",
  "@matomezu/language-ko:Korean": "韩语",
  "@matomezu/language-de:Shows the screen in German": "以德语显示界面",
  "@matomezu/language-ko:Shows the screen in Korean": "以韩语显示界面",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "繁体中文",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "以繁体中文显示界面",
  "@matomezu/language-fr:French": "法语",
  "@matomezu/language-fr:Shows the screen in French": "以法语显示界面",
  "@matomezu/language-es:Spanish": "西班牙语",
  "@matomezu/language-es:Shows the screen in Spanish": "以西班牙语显示界面",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "葡萄牙语（巴西）",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese": "以巴西葡萄牙语显示界面",
  "@matomezu/language-vi:Vietnamese": "越南语",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "以越南语显示界面",
  "@matomezu/language-it:Italian": "意大利语",
  "@matomezu/language-it:Shows the screen in Italian": "以意大利语显示界面",
}
