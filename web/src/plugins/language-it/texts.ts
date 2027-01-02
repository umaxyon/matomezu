// イタリア語の訳を、訳す先ごとの表から 1 つに重ねた物。画面は、イタリア語で開くときだけ、別のファイルに分けて読み込む（ui.ts）
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { IT_ART } from "./art"
import { IT_AWS_ICONS } from "./aws-icons"
import { IT_BASE } from "./base"
import { IT_BIRD } from "./bird"
import { IT_BOX } from "./box"
import { IT_BUNDLED_IMAGE } from "./bundled-image"
import { IT_CLASS_ER } from "./class-er"
import { IT_CONTROL_CENTER } from "./control-center"
import { IT_CORE } from "./core"
import { IT_DATA } from "./data"
import { IT_DIR } from "./dir"
import { IT_DRAWING } from "./drawing"
import { IT_EMOJI } from "./emoji"
import { IT_FAVORITES } from "./favorites"
import { IT_FLOWCHART } from "./flowchart"
import { IT_HTML } from "./html"
import { IT_IMAGE } from "./image"
import { IT_LINE } from "./line"
import { IT_LIST } from "./list"
import { IT_MANUAL } from "./manual"
import { IT_MARKDOWN } from "./markdown"
import { IT_MODEL_TRIAL } from "./model-trial"
import { IT_NETWORK } from "./network"
import { IT_PAPER } from "./paper"
import { IT_PROJECT_GLOSSARY } from "./project-glossary"
import { IT_QUESTION } from "./question"
import { IT_RATING } from "./rating"
import { IT_RELEASE_NOTES } from "./release-notes"
import { IT_SCRAP } from "./scrap"
import { IT_SEQUENCE } from "./sequence"
import { IT_SERVICE_ICON } from "./service-icon"
import { IT_SHAPE } from "./shape"
import { IT_SLIDE } from "./slide"
import { IT_SLIDE_PAGE } from "./slide-page"
import { IT_TASKBOARD } from "./taskboard"
import { IT_TOUR } from "./tour"
import { IT_TREE } from "./tree"
import { IT_WORKFLOW } from "./workflow"
import { IT_WORKROOM_NOTE } from "./workroom-note"

// 文言の鍵 → 訳（このプラグインの名前と説明の訳は plugin.ts、システムフォルダの名前は folder-names.ts）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
export const IT_TEXTS: Readonly<Partial<Record<MessageKey, string>>> = {
  ...IT_CORE,
  ...IT_BASE,
  ...IT_BIRD,
  ...IT_CONTROL_CENTER,
  ...IT_PAPER,
  ...IT_BOX,
  ...IT_LIST,
  ...IT_LINE,
  ...IT_CLASS_ER,
  ...IT_SHAPE,
  ...IT_ART,
  ...IT_SERVICE_ICON,
  ...IT_AWS_ICONS,
  ...IT_RATING,
  ...IT_SCRAP,
  ...IT_SLIDE,
  ...IT_DRAWING,
  ...IT_FLOWCHART,
  ...IT_TREE,
  ...IT_SEQUENCE,
  ...IT_DIR,
  ...IT_MARKDOWN,
  ...IT_HTML,
  ...IT_QUESTION,
  ...IT_SLIDE_PAGE,
  ...IT_BUNDLED_IMAGE,
  ...IT_IMAGE,
  ...IT_DATA,
  ...IT_RELEASE_NOTES,
  ...IT_WORKROOM_NOTE,
  ...IT_MANUAL,
  ...IT_PROJECT_GLOSSARY,
  ...IT_WORKFLOW,
  ...IT_TASKBOARD,
  ...IT_NETWORK,
  ...IT_EMOJI,
  ...IT_TOUR,
  ...IT_FAVORITES,
  ...IT_MODEL_TRIAL,
  "@matomezu/language-de:German": "Tedesco",
  "@matomezu/language-de:Shows the screen in German": "Mostra la schermata in tedesco",
  "@matomezu/language-ko:Korean": "Coreano",
  "@matomezu/language-ko:Shows the screen in Korean": "Mostra la schermata in coreano",
  "@matomezu/language-zh-cn:Chinese (Simplified)": "Cinese (semplificato)",
  "@matomezu/language-zh-cn:Shows the screen in Simplified Chinese": "Mostra la schermata in cinese semplificato",
  "@matomezu/language-zh-tw:Chinese (Traditional)": "Cinese (tradizionale)",
  "@matomezu/language-zh-tw:Shows the screen in Traditional Chinese": "Mostra la schermata in cinese tradizionale",
  "@matomezu/language-fr:French": "Francese",
  "@matomezu/language-fr:Shows the screen in French": "Mostra la schermata in francese",
  "@matomezu/language-es:Spanish": "Spagnolo",
  "@matomezu/language-es:Shows the screen in Spanish": "Mostra la schermata in spagnolo",
  "@matomezu/language-pt-br:Portuguese (Brazil)": "Portoghese (Brasile)",
  "@matomezu/language-pt-br:Shows the screen in Brazilian Portuguese": "Mostra la schermata in portoghese brasiliano",
  "@matomezu/language-vi:Vietnamese": "Vietnamita",
  "@matomezu/language-vi:Shows the screen in Vietnamese": "Mostra la schermata in vietnamita",
}
