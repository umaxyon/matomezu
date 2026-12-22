// 中国語（繁体字）のプラグイン: 言語パック 1 つ。土台とビルトインプラグインの文言を、訳す先ごとのファイル（土台は core.ts）で訳す。
// 訳語は terms.md の対訳表にそろえる。訳す先ごとの表は鍵が重ならない（1 つの鍵は 1 つの表にだけある）
import type { MessageKey } from "../../plugin-api"
import { defineBuiltin } from "../../plugin-api/builtin"
import { ZH_TW_ART } from "./art"
import { ZH_TW_AWS_ICONS } from "./aws-icons"
import { ZH_TW_BASE } from "./base"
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
import { kit } from "./kit"
import { ZH_TW_LINE } from "./line"
import { ZH_TW_LIST } from "./list"
import { ZH_TW_MANUAL } from "./manual"
import { ZH_TW_MARKDOWN } from "./markdown"
import { ZH_TW_NETWORK } from "./network"
import { ZH_TW_PAPER } from "./paper"
import { ZH_TW_PROJECT_GLOSSARY } from "./project-glossary"
import { ZH_TW_QUESTION } from "./question"
import { ZH_TW_RATING } from "./rating"
import { ZH_TW_RELEASE_NOTES } from "./release-notes"
import { ZH_TW_SCRAP } from "./scrap"
import { ZH_TW_SERVICE_ICON } from "./service-icon"
import { ZH_TW_SHAPE } from "./shape"
import { ZH_TW_SLIDE } from "./slide"
import { ZH_TW_SLIDE_PAGE } from "./slide-page"
import { ZH_TW_TASKBOARD } from "./taskboard"
import { ZH_TW_TOUR } from "./tour"
import { ZH_TW_TREE } from "./tree"
import { ZH_TW_WORKFLOW } from "./workflow"
import { ZH_TW_WORKROOM_NOTE } from "./workroom-note"

// 中国語（繁体字）の訳（文言の鍵 → 訳）。型は鍵と訳の字を持たない（ビルトインの一覧の型が、型を書き出せる長さを超えないように）
const MESSAGES: Readonly<Partial<Record<MessageKey, string>>> = {
  ...ZH_TW_CORE,
  ...ZH_TW_BASE,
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
  [kit.message("Chinese (Traditional)")]: "繁體中文",
  [kit.message("Shows the screen in Traditional Chinese")]: "以繁體中文顯示畫面",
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
}

// 中国語（繁体字）の言語パック
const TRADITIONAL_CHINESE = kit.defineLanguagePack({
  lang: "zh-TW",
  name: "繁體中文",
  messages: MESSAGES,
  // 日本語の字体（スキンの字体）より前に置き、漢字を繁体字の字形で出す（Windows・macOS・Linux の順）
  screenFonts: ["Microsoft JhengHei UI", "PingFang TC", "Noto Sans CJK TC", "Noto Sans TC"],
  alsoFor: ["zh-Hant", "zh-HK", "zh-MO"],
})

export const LANGUAGE_ZH_TW_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Chinese (Traditional)",
    description: "Shows the screen in Traditional Chinese",
    languages: [TRADITIONAL_CHINESE],
  }),
)

declare module "../../core/catalog" {
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
