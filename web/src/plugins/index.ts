// ビルトインプラグインの一覧（React を使わないインスタンス用）。matomezu が何でできているかは、ここの並びと、それぞれの index.ts で分かる
import { AWS_ICONS_PLUGIN } from "./aws-icons"
import { BASE } from "./base"
import { CONTROL_CENTER, CONTROL_CENTER_PLUGIN } from "./control-center"
import { EMOJI_PLUGIN } from "./emoji"
import { FAVORITES_PLUGIN } from "./favorites"
import { ART_PLUGIN } from "./items/art"
import { BOX_PLUGIN } from "./items/box"
import { BUNDLED_IMAGE_PLUGIN } from "./items/bundled-image"
import { CLASS_ER_PLUGIN } from "./items/class-er"
import { LINE_PLUGIN } from "./items/line"
import { LIST_PLUGIN } from "./items/list"
import { RATING_PLUGIN } from "./items/rating"
import { SCRAP_BOX_PLUGIN } from "./items/scrap"
import { SERVICE_ICON_PLUGIN } from "./items/service-icon"
import { SHAPE_PLUGIN } from "./items/shape"
import { SLIDE_PLUGIN } from "./items/slide"
import { LANGUAGE_DE_PLUGIN } from "./language-de"
import { LANGUAGE_ES_PLUGIN } from "./language-es"
import { LANGUAGE_FR_PLUGIN } from "./language-fr"
import { LANGUAGE_KO_PLUGIN } from "./language-ko"
import { LANGUAGE_PT_BR_PLUGIN } from "./language-pt-br"
import { LANGUAGE_ZH_CN_PLUGIN } from "./language-zh-cn"
import { LANGUAGE_ZH_TW_PLUGIN } from "./language-zh-tw"
import { MANUAL_PLUGIN } from "./manual"
import { MODEL_TRIAL_PLUGIN } from "./model-trial"
import { NETWORK_PLUGIN } from "./network"
import { DATA_PLUGIN } from "./page-types/data"
import { DIR_PLUGIN } from "./page-types/dir"
import { DRAWING_PLUGIN } from "./page-types/drawing"
import { FLOWCHART_PLUGIN } from "./page-types/flowchart"
import { HTML_PLUGIN } from "./page-types/html"
import { IMAGE_PLUGIN } from "./page-types/image"
import { MARKDOWN_PLUGIN } from "./page-types/markdown"
import { QUESTION_PLUGIN } from "./page-types/question"
import { RELEASE_NOTES_PLUGIN } from "./page-types/release-notes"
import { SLIDE_PAGE_PLUGIN } from "./page-types/slide-page"
import { TREE_PLUGIN } from "./page-types/tree"
import { WORKROOM_NOTE_PLUGIN } from "./page-types/workroom-note"
import { PAPER_PLUGIN } from "./paper"
import { PROJECT_GLOSSARY_PLUGIN } from "./project-glossary"
import { TASKBOARD_PLUGIN } from "./taskboard"
import { TOUR_PLUGIN } from "./tour"
import { WORKFLOW_PLUGIN } from "./workflow"

// 土台とコントロールセンターと、ページに置く物・ページのタイプのプラグイン
const PAGE_PARTS = [
  BASE,
  CONTROL_CENTER_PLUGIN,
  PAPER_PLUGIN,
  BOX_PLUGIN,
  LIST_PLUGIN,
  LINE_PLUGIN,
  CLASS_ER_PLUGIN,
  SHAPE_PLUGIN,
  ART_PLUGIN,
  SERVICE_ICON_PLUGIN,
  AWS_ICONS_PLUGIN,
  RATING_PLUGIN,
  BUNDLED_IMAGE_PLUGIN,
  SCRAP_BOX_PLUGIN,
  SLIDE_PLUGIN,
  DRAWING_PLUGIN,
  FLOWCHART_PLUGIN,
  TREE_PLUGIN,
  DIR_PLUGIN,
  MARKDOWN_PLUGIN,
  HTML_PLUGIN,
  QUESTION_PLUGIN,
  SLIDE_PAGE_PLUGIN,
  IMAGE_PLUGIN,
  DATA_PLUGIN,
  RELEASE_NOTES_PLUGIN,
  WORKROOM_NOTE_PLUGIN,
] as const

// 作業の機能と言語パックのプラグイン
const FEATURES = [
  PROJECT_GLOSSARY_PLUGIN,
  WORKFLOW_PLUGIN,
  TASKBOARD_PLUGIN,
  NETWORK_PLUGIN,
  EMOJI_PLUGIN,
  TOUR_PLUGIN,
  MANUAL_PLUGIN,
  FAVORITES_PLUGIN,
  MODEL_TRIAL_PLUGIN,
  LANGUAGE_DE_PLUGIN,
  LANGUAGE_KO_PLUGIN,
  LANGUAGE_ZH_CN_PLUGIN,
  LANGUAGE_ZH_TW_PLUGIN,
  LANGUAGE_FR_PLUGIN,
  LANGUAGE_ES_PLUGIN,
  LANGUAGE_PT_BR_PLUGIN,
] as const

// 型は、2 つの並びの型を指して書く（1 つの並びから推論させると、tsc が宣言ファイルに書き出せる長さを超える）
export const BUILTIN: readonly [...typeof PAGE_PARTS, ...typeof FEATURES] = [...PAGE_PARTS, ...FEATURES]

// ビルトインのインスタンスの、コントロールセンター（エンジンとテストが読む。画面は plugins/ui.ts の同じ値を読む）
export const BUILTIN_CONTROL_CENTER = CONTROL_CENTER.id
