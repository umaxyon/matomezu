// ビルトインプラグインの一覧（React を使わないインスタンス用）。matomezu が何でできているかは、ここの並びと、それぞれの index.ts で分かる
import { AWS_ICONS_PLUGIN } from "./aws-icons"
import { BASE } from "./base"
import { CONTROL_CENTER, CONTROL_CENTER_PLUGIN } from "./control-center"
import { EMOJI_PLUGIN } from "./emoji"
import { FAVORITES_PLUGIN } from "./favorites"
import { ART_PLUGIN } from "./items/art"
import { BIRD_PLUGIN } from "./items/bird"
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
import { LANGUAGE_IT_PLUGIN } from "./language-it"
import { LANGUAGE_KO_PLUGIN } from "./language-ko"
import { LANGUAGE_PT_BR_PLUGIN } from "./language-pt-br"
import { LANGUAGE_VI_PLUGIN } from "./language-vi"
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
import { SEQUENCE_PLUGIN } from "./page-types/sequence"
import { SLIDE_PAGE_PLUGIN } from "./page-types/slide-page"
import { TREE_PLUGIN } from "./page-types/tree"
import { WORKROOM_NOTE_PLUGIN } from "./page-types/workroom-note"
import { PAPER_PLUGIN } from "./paper"
import { PROJECT_GLOSSARY_PLUGIN } from "./project-glossary"
import { TASKBOARD_PLUGIN } from "./taskboard"
import { TOUR_PLUGIN } from "./tour"
import { WORKFLOW_PLUGIN } from "./workflow"

// 型も 1 つずつ名前で書く（書かないと、全部のプラグインの型が 1 つに展開され、プラグイン SDK の型の書き出しが長さの上限を超える）
// items/ の並びは、機能台帳の順でアイテムを選ぶ所（スライドと背景のツールボックスなど）の順も決める: 描画シェイプ、シェイプパネルの形、リスト
export const BUILTIN: readonly [
  typeof BASE,
  typeof CONTROL_CENTER_PLUGIN,
  typeof PAPER_PLUGIN,
  typeof BOX_PLUGIN,
  typeof LINE_PLUGIN,
  typeof CLASS_ER_PLUGIN,
  typeof SLIDE_PLUGIN,
  typeof SHAPE_PLUGIN,
  typeof ART_PLUGIN,
  typeof BIRD_PLUGIN,
  typeof SERVICE_ICON_PLUGIN,
  typeof AWS_ICONS_PLUGIN,
  typeof RATING_PLUGIN,
  typeof BUNDLED_IMAGE_PLUGIN,
  typeof SCRAP_BOX_PLUGIN,
  typeof LIST_PLUGIN,
  typeof DRAWING_PLUGIN,
  typeof FLOWCHART_PLUGIN,
  typeof TREE_PLUGIN,
  typeof SEQUENCE_PLUGIN,
  typeof DIR_PLUGIN,
  typeof MARKDOWN_PLUGIN,
  typeof HTML_PLUGIN,
  typeof QUESTION_PLUGIN,
  typeof SLIDE_PAGE_PLUGIN,
  typeof IMAGE_PLUGIN,
  typeof DATA_PLUGIN,
  typeof RELEASE_NOTES_PLUGIN,
  typeof WORKROOM_NOTE_PLUGIN,
  typeof PROJECT_GLOSSARY_PLUGIN,
  typeof WORKFLOW_PLUGIN,
  typeof TASKBOARD_PLUGIN,
  typeof NETWORK_PLUGIN,
  typeof EMOJI_PLUGIN,
  typeof TOUR_PLUGIN,
  typeof MANUAL_PLUGIN,
  typeof FAVORITES_PLUGIN,
  typeof MODEL_TRIAL_PLUGIN,
  typeof LANGUAGE_DE_PLUGIN,
  typeof LANGUAGE_KO_PLUGIN,
  typeof LANGUAGE_ZH_CN_PLUGIN,
  typeof LANGUAGE_ZH_TW_PLUGIN,
  typeof LANGUAGE_FR_PLUGIN,
  typeof LANGUAGE_ES_PLUGIN,
  typeof LANGUAGE_PT_BR_PLUGIN,
  typeof LANGUAGE_VI_PLUGIN,
  typeof LANGUAGE_IT_PLUGIN,
] = [
  BASE,
  CONTROL_CENTER_PLUGIN,
  PAPER_PLUGIN,
  BOX_PLUGIN,
  LINE_PLUGIN,
  CLASS_ER_PLUGIN,
  SLIDE_PLUGIN,
  SHAPE_PLUGIN,
  ART_PLUGIN,
  BIRD_PLUGIN,
  SERVICE_ICON_PLUGIN,
  AWS_ICONS_PLUGIN,
  RATING_PLUGIN,
  BUNDLED_IMAGE_PLUGIN,
  SCRAP_BOX_PLUGIN,
  LIST_PLUGIN,
  DRAWING_PLUGIN,
  FLOWCHART_PLUGIN,
  TREE_PLUGIN,
  SEQUENCE_PLUGIN,
  DIR_PLUGIN,
  MARKDOWN_PLUGIN,
  HTML_PLUGIN,
  QUESTION_PLUGIN,
  SLIDE_PAGE_PLUGIN,
  IMAGE_PLUGIN,
  DATA_PLUGIN,
  RELEASE_NOTES_PLUGIN,
  WORKROOM_NOTE_PLUGIN,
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
  LANGUAGE_VI_PLUGIN,
  LANGUAGE_IT_PLUGIN,
]

// ビルトインのインスタンスの、コントロールセンター（エンジンとテストが読む。画面は plugins/ui.ts の同じ値を読む）
export const BUILTIN_CONTROL_CENTER = CONTROL_CENTER.id
