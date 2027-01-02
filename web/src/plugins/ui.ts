// ビルトインプラグインの一覧（画面のあるインスタンス用。どのプラグインにも見た目を結んだもの）と、それを渡したインスタンスの既定の UI マッピング
import { defineLayout, type LayoutDef } from "../plugin-api/ui"
import { AWS_ICONS_UI } from "./aws-icons/ui"
import { BASE_UI } from "./base/ui"
import { CONTROL_CENTER } from "./control-center"
import { CONTROL_CENTER_UI } from "./control-center/ui"
import { EMOJI_UI } from "./emoji/ui"
import { FAVORITES_UI } from "./favorites/ui"
import { ART_UI } from "./items/art/ui"
import { BIRD_UI } from "./items/bird/ui"
import { BOX_UI } from "./items/box/ui"
import { BUNDLED_IMAGE_UI } from "./items/bundled-image/ui"
import { CLASS_ER_UI } from "./items/class-er/ui"
import { LINE_UI } from "./items/line/ui"
import { LIST_UI } from "./items/list/ui"
import { RATING_UI } from "./items/rating/ui"
import { SCRAP_BOX_UI } from "./items/scrap/ui"
import { SERVICE_ICON_UI } from "./items/service-icon/ui"
import { SHAPE_UI } from "./items/shape/ui"
import { SLIDE_UI } from "./items/slide/ui"
import { LANGUAGE_DE_LOADER, LANGUAGE_DE_UI } from "./language-de/ui"
import { LANGUAGE_ES_LOADER, LANGUAGE_ES_UI } from "./language-es/ui"
import { LANGUAGE_FR_LOADER, LANGUAGE_FR_UI } from "./language-fr/ui"
import { LANGUAGE_IT_LOADER, LANGUAGE_IT_UI } from "./language-it/ui"
import { LANGUAGE_KO_LOADER, LANGUAGE_KO_UI } from "./language-ko/ui"
import { LANGUAGE_PT_BR_LOADER, LANGUAGE_PT_BR_UI } from "./language-pt-br/ui"
import { LANGUAGE_VI_LOADER, LANGUAGE_VI_UI } from "./language-vi/ui"
import { LANGUAGE_ZH_CN_LOADER, LANGUAGE_ZH_CN_UI } from "./language-zh-cn/ui"
import { LANGUAGE_ZH_TW_LOADER, LANGUAGE_ZH_TW_UI } from "./language-zh-tw/ui"
import { MANUAL_UI } from "./manual/ui"
import { MODEL_TRIAL_UI } from "./model-trial/ui"
import { NETWORK_UI } from "./network/ui"
import { DATA_UI } from "./page-types/data/ui"
import { DIR_UI } from "./page-types/dir/ui"
import { DRAWING_UI } from "./page-types/drawing/ui"
import { FLOWCHART_UI } from "./page-types/flowchart/ui"
import { HTML_UI } from "./page-types/html/ui"
import { IMAGE_UI } from "./page-types/image/ui"
import { MARKDOWN_UI } from "./page-types/markdown/ui"
import { QUESTION_UI } from "./page-types/question/ui"
import { RELEASE_NOTES_UI } from "./page-types/release-notes/ui"
import { SEQUENCE_UI } from "./page-types/sequence/ui"
import { SLIDE_PAGE_UI } from "./page-types/slide-page/ui"
import { TREE_UI } from "./page-types/tree/ui"
import { WORKROOM_NOTE_UI } from "./page-types/workroom-note/ui"
import { PAPER_UI } from "./paper/ui"
import { PROJECT_GLOSSARY_UI } from "./project-glossary/ui"
import { TASKBOARD_UI } from "./taskboard/ui"
import { TOUR_UI } from "./tour/ui"
import { WORKFLOW_UI } from "./workflow/ui"

// 画面の並び。土台の言語（英語・日本語）のほかの言語パックは、自分の名前と説明・システムフォルダの名前のほかの訳を持たず、builtinsIn が使う言語の訳だけを読み込んで入れる
// 型も 1 つずつ名前で書く（書かないと、全部のプラグインの型が 1 つに展開され、プラグイン SDK の型の書き出しが長さの上限を超える）
export const BUILTIN_UI: readonly [
  typeof BASE_UI,
  typeof CONTROL_CENTER_UI,
  typeof PAPER_UI,
  typeof BOX_UI,
  typeof LINE_UI,
  typeof CLASS_ER_UI,
  typeof SLIDE_UI,
  typeof SHAPE_UI,
  typeof ART_UI,
  typeof BIRD_UI,
  typeof SERVICE_ICON_UI,
  typeof AWS_ICONS_UI,
  typeof RATING_UI,
  typeof BUNDLED_IMAGE_UI,
  typeof SCRAP_BOX_UI,
  typeof LIST_UI,
  typeof DRAWING_UI,
  typeof FLOWCHART_UI,
  typeof TREE_UI,
  typeof SEQUENCE_UI,
  typeof DIR_UI,
  typeof MARKDOWN_UI,
  typeof HTML_UI,
  typeof QUESTION_UI,
  typeof SLIDE_PAGE_UI,
  typeof IMAGE_UI,
  typeof DATA_UI,
  typeof RELEASE_NOTES_UI,
  typeof WORKROOM_NOTE_UI,
  typeof PROJECT_GLOSSARY_UI,
  typeof WORKFLOW_UI,
  typeof TASKBOARD_UI,
  typeof NETWORK_UI,
  typeof EMOJI_UI,
  typeof TOUR_UI,
  typeof MANUAL_UI,
  typeof FAVORITES_UI,
  typeof MODEL_TRIAL_UI,
  typeof LANGUAGE_DE_UI,
  typeof LANGUAGE_KO_UI,
  typeof LANGUAGE_ZH_CN_UI,
  typeof LANGUAGE_ZH_TW_UI,
  typeof LANGUAGE_FR_UI,
  typeof LANGUAGE_ES_UI,
  typeof LANGUAGE_PT_BR_UI,
  typeof LANGUAGE_VI_UI,
  typeof LANGUAGE_IT_UI,
] = [
  BASE_UI,
  CONTROL_CENTER_UI,
  PAPER_UI,
  BOX_UI,
  LINE_UI,
  CLASS_ER_UI,
  SLIDE_UI,
  SHAPE_UI,
  ART_UI,
  BIRD_UI,
  SERVICE_ICON_UI,
  AWS_ICONS_UI,
  RATING_UI,
  BUNDLED_IMAGE_UI,
  SCRAP_BOX_UI,
  LIST_UI,
  DRAWING_UI,
  FLOWCHART_UI,
  TREE_UI,
  SEQUENCE_UI,
  DIR_UI,
  MARKDOWN_UI,
  HTML_UI,
  QUESTION_UI,
  SLIDE_PAGE_UI,
  IMAGE_UI,
  DATA_UI,
  RELEASE_NOTES_UI,
  WORKROOM_NOTE_UI,
  PROJECT_GLOSSARY_UI,
  WORKFLOW_UI,
  TASKBOARD_UI,
  NETWORK_UI,
  EMOJI_UI,
  TOUR_UI,
  MANUAL_UI,
  FAVORITES_UI,
  MODEL_TRIAL_UI,
  LANGUAGE_DE_UI,
  LANGUAGE_KO_UI,
  LANGUAGE_ZH_CN_UI,
  LANGUAGE_ZH_TW_UI,
  LANGUAGE_FR_UI,
  LANGUAGE_ES_UI,
  LANGUAGE_PT_BR_UI,
  LANGUAGE_VI_UI,
  LANGUAGE_IT_UI,
]

// ビルトインのインスタンスの、コントロールセンター（画面の入口が読む。plugins/index.ts から読むと、全部の言語の訳が画面に入る）
export const BUILTIN_CONTROL_CENTER = CONTROL_CENTER.id

// 訳を分けて持つ言語の、訳の入った見た目の読み込み
const LOADERS = [
  LANGUAGE_DE_LOADER,
  LANGUAGE_KO_LOADER,
  LANGUAGE_ZH_CN_LOADER,
  LANGUAGE_ZH_TW_LOADER,
  LANGUAGE_FR_LOADER,
  LANGUAGE_ES_LOADER,
  LANGUAGE_PT_BR_LOADER,
  LANGUAGE_VI_LOADER,
  LANGUAGE_IT_LOADER,
]

// 訳を分けて持つ言語（窓は、開くときの言語の訳だけを読み込む）
export const SPLIT_LANGS: readonly string[] = LOADERS.map(l => l.lang)

// 言語 lang の訳を読み込んで入れた、画面の並び（分けて持つ言語でなければ、そのまま）
export async function builtinsIn(lang: string): Promise<typeof BUILTIN_UI> {
  const loaded = await LOADERS.find(l => l.lang === lang)?.load()
  return BUILTIN_UI.map(p => (p.id === loaded?.id ? loaded : p)) as unknown as typeof BUILTIN_UI
}

// 画面の分割: 画面を分割（分割中は出さず、右クリックしたステージを閉じるを出す）
const SPLIT_ROWS = ["@matomezu/base:stage-split", "@matomezu/base:stage-close"] as const

// 既定の UI マッピング。インスタンスは MatomezuProvider にこれか、これを写して直したものを渡す
export const DEFAULT_LAYOUT = defineLayout({
  id: "default",
  slots: {
    stopped: ["@matomezu/base:stopped-mark"],
    root: [
      // 字体の並びを先に置く（ほかの物が字を測る前に）
      "@matomezu/base:page-font",
      // 窓の上に出す帯（窓の中身を下げる）なので、窓より先に置く
      "@matomezu/base:pane-lost-band",
      "@matomezu/base:window",
      "@matomezu/base:dialog-host",
      "@matomezu/base:menu-host",
      "@matomezu/base:busy-host",
      "@matomezu/base:toast-host",
      "@matomezu/base:tour-host",
      "@matomezu/base:stale-build",
      "@matomezu/base:offline-mark",
      "@matomezu/base:note-read-notice",
      "@matomezu/base:bookmark-host",
      "@matomezu/base:mail-watch",
      "@matomezu/base:join-request-watch",
      "@matomezu/network:pairing-request-watch",
      "@matomezu/model-trial:trial-runner",
      "@matomezu/base:unreadable-notice",
      "@matomezu/base:edit-lock",
      "@matomezu/base:tool-picker",
      "@matomezu/base:search-dialog",
    ],
    "@matomezu/base:book-screen": ["@matomezu/base:workspace"],
    "@matomezu/base:library-screen": ["@matomezu/base:library-screen-view"],
    "@matomezu/control-center:screen": ["@matomezu/control-center:screen"],
    "@matomezu/taskboard:ticket-screen": ["@matomezu/taskboard:ticket-screen-view"],
    "@matomezu/control-center:side-column": [
      "@matomezu/control-center:user-panel",
      "@matomezu/taskboard:project-list",
      "@matomezu/control-center:participant-list",
      "@matomezu/network:other-hosts",
    ],
    "@matomezu/control-center:content-areas": [
      "@matomezu/control-center:mailbox-area",
      "@matomezu/control-center:library-area",
      "@matomezu/control-center:projects-area",
      "@matomezu/control-center:wide-search-tile",
      "@matomezu/control-center:developer-log-area",
    ],
    "@matomezu/control-center:footer-frames": ["@matomezu/control-center:workroom-footer"],
    "@matomezu/control-center:projects": ["@matomezu/taskboard:taskboard"],
    "@matomezu/control-center:workroom-columns": ["@matomezu/taskboard:workroom-columns"],
    "@matomezu/control-center:workroom-row-line": ["@matomezu/taskboard:workroom-current-line"],
    "@matomezu/taskboard:project-settings-general": ["@matomezu/project-glossary:project-settings-row"],
    "@matomezu/base:participant-welcome-extras": ["@matomezu/taskboard:first-project-welcome"],
    "@matomezu/base:usage-tour-rows": ["@matomezu/model-trial:venue-tour-row", "@matomezu/manual:manuals-row"],
    "@matomezu/taskboard:first-project-steps": [
      "@matomezu/workflow:welcome-step",
      "@matomezu/project-glossary:welcome-step",
      "@matomezu/taskboard:first-project-admin-step",
    ],
    "@matomezu/taskboard:new-project-steps": [
      "@matomezu/workflow:welcome-step",
      "@matomezu/project-glossary:welcome-step",
    ],
    "@matomezu/taskboard:workflow-view": ["@matomezu/workflow:workflow"],
    "@matomezu/workflow:workflow-tools": ["@matomezu/model-trial:workflow-trial-button"],
    "@matomezu/taskboard:story-map-footer": [
      "@matomezu/taskboard:release-notes-button",
      "@matomezu/workflow:story-map-button",
      "@matomezu/project-glossary:story-map-button",
    ],
    "@matomezu/control-center:picked-detail": ["@matomezu/network:paired-host-detail"],
    "@matomezu/base:one-screen": ["@matomezu/base:screens-view"],
    "@matomezu/base:split-rows": ["@matomezu/base:screens-view"],
    "@matomezu/base:stage-top": [],
    "@matomezu/base:stage-bottom-left": ["@matomezu/base:tool-switch"],
    "@matomezu/base:stage-side": ["@matomezu/base:page-list"],
    "@matomezu/base:stage-body": ["@matomezu/base:book-view", "@matomezu/base:print-preview-scrollbars"],
    "@matomezu/base:book-layers": [
      "@matomezu/base:paper-layer",
      "@matomezu/base:print-area-layer",
      "@matomezu/slide:slide-layer",
      "@matomezu/base:book-content",
      "@matomezu/base:reference-layer",
      "@matomezu/base:bird-tool-layer",
      "@matomezu/project-glossary:term-tool-layer",
      "@matomezu/base:stand-layer",
      "@matomezu/base:note-layer",
      "@matomezu/base:mark-layer",
      "@matomezu/base:mail-layer",
      "@matomezu/base:submitted-layer",
      "@matomezu/base:background-band",
    ],
    "@matomezu/base:screen-layers": [
      "@matomezu/base:bird-tool-layer",
      "@matomezu/project-glossary:term-tool-layer",
      "@matomezu/base:stand-layer",
      "@matomezu/base:note-layer",
      "@matomezu/base:mark-layer",
    ],
    "@matomezu/base:dialog-layers": [
      "@matomezu/base:bird-tool-layer",
      "@matomezu/base:stand-layer",
      "@matomezu/base:note-layer",
      "@matomezu/base:mark-layer",
    ],
    "@matomezu/base:sheet-layers": ["@matomezu/slide:slide-sheet", "@matomezu/base:sheet-content"],
    "@matomezu/base:stage-bottom": [
      "@matomezu/base:footer-close-button",
      "@matomezu/base:book-name",
      "@matomezu/base:page-place",
      "@matomezu/base:page-tabs",
      "@matomezu/base:visitor-chip",
      "@matomezu/base:footer-widen-button",
    ],
    "@matomezu/base:book-name-head": ["@matomezu/base:worker-birds", "@matomezu/base:book-place"],
    "@matomezu/base:book-name-tail": ["@matomezu/base:work-record-stub", "@matomezu/manual:manual-notice"],
    "@matomezu/base:stage-corner": ["@matomezu/base:scrap-carry"],
    "@matomezu/base:footer-menu-map": ["@matomezu/base:footer-menu-minimap"],
    "@matomezu/base:footer-menu-split": ["@matomezu/base:stage-split-button"],
    "@matomezu/base:footer-menu-history": ["@matomezu/base:history-buttons"],
    "@matomezu/base:footer-menu-basics": [
      "@matomezu/base:stage-menu-buttons",
      "@matomezu/base:print-area-toggle",
      "@matomezu/base:background-button",
      "@matomezu/base:print-preview-button",
    ],
    "@matomezu/base:footer-menu-book-tools": [
      "@matomezu/base:toolbox",
      "@matomezu/sequence:wrap-tools",
      "@matomezu/base:scrap-tray-button",
    ],
    "@matomezu/base:footer-menu-end": ["@matomezu/base:control-center-button"],
    "@matomezu/base:right-side-panel": ["@matomezu/base:print-preview-panel", "@matomezu/base:print-check-panel"],
    "@matomezu/base:settings-categories": [
      "@matomezu/base:settings-general",
      "@matomezu/base:settings-workroom",
      "@matomezu/workroom-note:settings",
      "@matomezu/markdown:settings",
      "@matomezu/base:settings-keys",
      "@matomezu/base:settings-arrangement",
      "@matomezu/base:settings-plugins",
      "@matomezu/network:settings",
      "@matomezu/base:settings-update",
      "@matomezu/base:settings-backup",
    ],
    "@matomezu/base:system-folder-view": [
      "@matomezu/base:scrap-tray-view",
      "@matomezu/base:examples-view",
      "@matomezu/favorites:favorites-view",
    ],
    "@matomezu/base:mail-actions": [
      "@matomezu/base:proposal-actions",
      "@matomezu/base:close-request-actions",
      "@matomezu/base:question-mail-actions",
      "@matomezu/base:wait-nudge-actions",
      "@matomezu/project-glossary:term-proposal-mail-actions",
      "@matomezu/model-trial:trial-request-mail-actions",
      "@matomezu/tour:tour-mail-actions",
      "@matomezu/workflow:received-actions",
      "@matomezu/workflow:failure-actions",
    ],
    "@matomezu/base:mail-mark": [
      "@matomezu/base:proposal-mark",
      "@matomezu/base:question-mail-mark",
      "@matomezu/base:close-request-mark",
      "@matomezu/project-glossary:term-proposal-mail-mark",
      "@matomezu/model-trial:trial-request-mail-mark",
    ],
    "@matomezu/base:bookmarks": [
      "@matomezu/base:permission-bookmarks",
      "@matomezu/base:tool-denied-bookmarks",
      "@matomezu/base:join-request-bookmarks",
      "@matomezu/network:pairing-request-bookmarks",
      "@matomezu/base:mail-bookmarks",
    ],
    "@matomezu/base:wide-search-modes": [
      "@matomezu/taskboard:wide-search-ticket",
      "@matomezu/base:wide-search-full-text",
    ],
    "@matomezu/base:trash-tools": ["@matomezu/taskboard:closed-projects-button"],
    "@matomezu/base:rich-bar": [
      "@matomezu/base:rich-bar-bold",
      "@matomezu/base:rich-bar-marker",
      "@matomezu/base:rich-bar-colors",
    ],
    "@matomezu/base:text-assists": ["@matomezu/emoji:panel"],
    "@matomezu/base:text-suggesters": ["@matomezu/emoji:suggest"],
    "@matomezu/base:record-openers": [
      "@matomezu/taskboard:wide-search-open-ticket",
      "@matomezu/taskboard:wide-search-open-history",
    ],
    "@matomezu/base:question-openers": ["@matomezu/taskboard:ticket-question-opener"],
    "@matomezu/base:corner-statuses": ["@matomezu/base:folded-note-status", "@matomezu/base:read-note-status"],
  },
  menus: {
    "@matomezu/base:stage-menu": [
      { either: ["@matomezu/base:binder-settings-opened", "@matomezu/base:page-settings"] },
    ],
  },
  // 右プレスメニューの右プレスボタン（ポインタを挟んで道具の並びの反対側に、横 1 列で並べる。道具を並べない所では、ボタンだけをポインタの下に）
  pickerMenu: [
    "@matomezu/control-center:mailbox-area-go",
    "@matomezu/control-center:library-area-go",
    "@matomezu/control-center:projects-area-go",
  ],
  // 右クリックのメニューの一番上の右プレスメニューは leadMenu が置く。ページのメニュー（kind が page の物）は、ページのタイプによらず pageMenu の同じ行を同じ順に並べる。
  // 物のメニューは、そのタイプの編集・設定、区切って切り取り・コピー・貼り付け・複製、区切って重なり順、区切って削除の順
  leadMenu: ["@matomezu/base:tool-picker"],
  // ページのメニューの共通の行。上の行（leadMenu の右プレスメニューの下）: スクラップを切り抜く・ブックスクリーンを閉じる（ブックスクリーンが 2 つ以上のときだけ）、
  // 区切って見え方（拡大縮小しないページでは出ない）と画面の分割。そのメニューの行（貼り付けなど）を挟んで、基本設定のダイアログ（ページのタブで開き、ブックに入っていればブックのタブも出す）と、
  // タイプの設定のダイアログを開く「〇〇設定…」（図面・フローチャート・ツリー・ディレクトリ構成図。開いたページのタイプの物だけが出る）
  pageMenu: {
    head: [
      "@matomezu/base:scrap-cut",
      "@matomezu/base:book-screen-close",
      "-",
      "@matomezu/base:zoom-fit",
      "@matomezu/base:zoom-reset",
      ...SPLIT_ROWS,
    ],
    tail: [
      "@matomezu/base:page-book-settings",
      "@matomezu/drawing:drawing-settings",
      "@matomezu/flowchart:flowchart-settings",
      "@matomezu/tree:tree-settings",
      "@matomezu/sequence:sequence-settings",
      "@matomezu/dir:dir-settings",
      "-",
      "@matomezu/base:library-open",
    ],
  },
  contextMenus: {
    "@matomezu/markdown:pane-context": [
      "@matomezu/markdown:pane-show-source",
      "@matomezu/markdown:pane-split-row",
      "@matomezu/markdown:pane-split-column",
      "@matomezu/markdown:pane-show-rendered",
    ],
    "@matomezu/paper:paper-context": [
      "@matomezu/paper:paper-paste-at",
      "-",
      "@matomezu/flowchart:page-align",
      "@matomezu/drawing:page-align",
    ],
    "@matomezu/dir:node-context": [
      "@matomezu/dir:node-settings",
      "@matomezu/dir:folder-sort-asc",
      "@matomezu/dir:folder-sort-desc",
      "-",
      "@matomezu/dir:node-delete",
    ],
    "@matomezu/question:question-context": [
      "@matomezu/base:book-screen-close",
      "-",
      ...SPLIT_ROWS,
      "-",
      "@matomezu/base:library-open",
    ],
    "@matomezu/sequence:sequence-context": [
      "@matomezu/sequence:lifeline-new",
      "@matomezu/sequence:arrow-add",
      "@matomezu/sequence:remark-add",
    ],
    "@matomezu/sequence:lifeline-context": [
      "@matomezu/sequence:caption-write",
      "@matomezu/sequence:lifeline-picture",
      "@matomezu/sequence:lifeline-look",
      "@matomezu/sequence:lifeline-color",
      "@matomezu/sequence:remark-add",
      "-",
      "@matomezu/sequence:delete",
    ],
    "@matomezu/sequence:step-context": [
      "@matomezu/sequence:caption-write",
      "@matomezu/sequence:to-reply",
      "@matomezu/sequence:to-call",
      "@matomezu/sequence:to-loop",
      "@matomezu/sequence:to-opt",
      "@matomezu/sequence:branch-add",
      "-",
      "@matomezu/sequence:arrow-add",
      "@matomezu/sequence:remark-add",
      "-",
      "@matomezu/sequence:wrap-loop",
      "@matomezu/sequence:wrap-opt",
      "@matomezu/sequence:wrap-alt",
      "@matomezu/sequence:unwrap",
      "-",
      "@matomezu/sequence:delete",
    ],
    "@matomezu/tree:node-context": [
      "@matomezu/tree:node-edit",
      "@matomezu/tree:node-color-edit",
      "@matomezu/tree:node-size-edit",
      "-",
      "@matomezu/tree:node-cut",
      "@matomezu/tree:node-copy",
      "@matomezu/tree:node-paste",
      "-",
      "@matomezu/tree:node-delete",
    ],
    "@matomezu/paper:item-context": [
      "@matomezu/paper:paper-attach",
      "@matomezu/paper:paper-detach",
      "@matomezu/paper:paper-edit",
      "@matomezu/base:scrap-open-original",
      "-",
      "@matomezu/paper:paper-cut",
      "@matomezu/paper:paper-copy",
      "@matomezu/paper:paper-paste",
      "@matomezu/paper:paper-duplicate",
      "-",
      "@matomezu/paper:paper-delete",
    ],
    // 書庫の行も物のメニューの並び: 開く、区切って作る、区切って名前の変更、区切ってロック、区切ってコピー・貼り付け・複製・参照を置く、区切って郵便で送る、区切ってお気に入り、区切って削除、区切ってプラグインが足した行（画像）
    "@matomezu/base:library-entry-context": [
      "@matomezu/base:library-entry-open",
      "@matomezu/base:library-entry-open-split",
      "-",
      "@matomezu/base:library-book-new",
      "@matomezu/base:library-folder-new",
      "@matomezu/base:library-page-new",
      "-",
      "@matomezu/base:library-entry-rename",
      "-",
      "@matomezu/base:library-entry-lock",
      "@matomezu/base:library-entry-unlock",
      "-",
      "@matomezu/base:library-entry-copy",
      "@matomezu/base:library-entry-paste",
      "@matomezu/base:library-entry-duplicate",
      "@matomezu/base:library-reference-place",
      "-",
      "@matomezu/base:entry-mail",
      "-",
      "@matomezu/favorites:favorite-add-of",
      "@matomezu/favorites:favorite-remove-of",
      "-",
      "@matomezu/base:library-entry-trash",
      "@matomezu/base:library-entry-remove",
      "-",
      "@matomezu/image:import-images",
      "@matomezu/image:scrap-make",
    ],
    "@matomezu/base:library-reference-context": [
      "@matomezu/base:library-reference-source",
      "@matomezu/base:library-reference-delete",
    ],
    "@matomezu/base:library-folder-context": [
      "@matomezu/base:library-book-new",
      "@matomezu/base:library-folder-new",
      "@matomezu/base:library-page-new",
      "-",
      "@matomezu/base:library-entry-paste",
      "-",
      "@matomezu/image:import-images",
    ],
    // 行は、メニューが自分で並べる（ページのタイプの一覧）
    "@matomezu/base:library-add-page-menu": [],
    // ページのタイプの一覧は、メニューが自分で並べる（その下に、区切り線を挟んで並ぶ）
    "@matomezu/base:add-page-menu": ["@matomezu/base:library-reference-choose"],
    // 行は、メニューが自分で並べる（ブックの並び）
    "@matomezu/base:footer-row-context": [],
    "@matomezu/base:page-context": [
      "@matomezu/base:page-open-split",
      "-",
      "@matomezu/base:page-duplicate",
      "@matomezu/base:scrap-cut",
      "@matomezu/base:background-edit",
      "@matomezu/base:page-settings-of",
      "@matomezu/base:print-preview-of",
      "-",
      "@matomezu/favorites:favorite-add-of",
      "@matomezu/favorites:favorite-remove-of",
      "-",
      "@matomezu/base:page-delete",
    ],
    "@matomezu/base:binder-context": [
      "@matomezu/base:binder-settings",
      "@matomezu/base:binder-duplicate",
      "@matomezu/base:print-preview-of",
      "-",
      "@matomezu/favorites:favorite-add-of",
      "@matomezu/favorites:favorite-remove-of",
      "-",
      "@matomezu/base:binder-delete",
    ],
    "@matomezu/base:reference-context": [
      "@matomezu/base:reference-source",
      "@matomezu/base:print-preview-of",
      "-",
      "@matomezu/base:reference-delete",
    ],
    "@matomezu/base:page-list-context": [
      "@matomezu/base:page-add-after",
      "@matomezu/base:page-duplicate",
      "@matomezu/base:scrap-cut",
      "@matomezu/base:background-edit",
      "@matomezu/base:page-settings-of",
      "@matomezu/base:print-preview-of",
      "-",
      "@matomezu/favorites:favorite-add-of",
      "@matomezu/favorites:favorite-remove-of",
      "-",
      "@matomezu/base:page-delete",
    ],
    "@matomezu/slide:slide-context": ["@matomezu/slide:slide-paste-at"],
    "@matomezu/slide:item-context": [
      "@matomezu/slide:slide-edit",
      "-",
      "@matomezu/slide:slide-cut",
      "@matomezu/slide:slide-copy",
      "@matomezu/slide:slide-paste-at",
      "@matomezu/slide:slide-duplicate",
      "-",
      "@matomezu/slide:slide-to-front",
      "@matomezu/slide:slide-forward",
      "@matomezu/slide:slide-backward",
      "@matomezu/slide:slide-to-back",
      "-",
      "@matomezu/slide:slide-delete",
    ],
    "@matomezu/list:row-context": [
      "@matomezu/list:list-add-row-below",
      "@matomezu/list:list-edit-row",
      "-",
      "@matomezu/list:list-delete-row",
    ],
    "@matomezu/class-er:row-context": ["@matomezu/class-er:box-edit-row", "-", "@matomezu/class-er:box-delete-row"],
    "@matomezu/data:sheet-row-context": [
      "@matomezu/data:sheet-row-add-above",
      "@matomezu/data:sheet-row-add-below",
      "-",
      "@matomezu/data:sheet-row-remove",
    ],
    "@matomezu/taskboard:ticket-context": [
      "@matomezu/taskboard:project-board-show",
      "@matomezu/taskboard:story-board-show",
      "@matomezu/taskboard:story-map-show",
    ],
    "@matomezu/line:line-context": ["@matomezu/line:line-edit", "-", "@matomezu/paper:paper-delete"],
  },
})

// 常駐が知らないブラウザ（画面 cookie が無い・合わない）で開いたときの UI マッピング: 根に開き方の案内だけを置く
export const UNKNOWN_BROWSER_LAYOUT = defineLayout({
  id: "unknown-browser",
  slots: { root: ["@matomezu/base:open-guide"] },
  menus: {},
})

// AI の会話の中のブラウザで、AI が開いたと分からない窓の UI マッピング: 根に、横で開く案内だけを置く
export const PANE_GUIDE_LAYOUT = defineLayout({
  id: "pane-guide",
  slots: { root: ["@matomezu/base:pane-guide"] },
  menus: {},
})

// 同じブラウザのビジターの窓が多すぎて、つながるのを待つ間の UI マッピング: 根にその案内だけを置く
export const TOO_MANY_WINDOWS_LAYOUT = defineLayout({
  id: "too-many-windows",
  slots: { root: ["@matomezu/base:too-many-windows"] },
  menus: {},
})

// 裏窓（AI に頼まれてページを描くために常駐が見えない形で起こしたブラウザの窓）の UI マッピング: 画面の UI マッピング placed の根を、ページの字の字体の並びと、描くページだけにする。
// 押す人がいないので、ページのメニューの共通の行は置かない（描くページから届かなくなった物は、画面の入口が落とす。ui/layout の onlyOpened）
export function drawPageLayout(placed: LayoutDef): LayoutDef {
  const { pageMenu: _, ...rest } = placed
  return {
    ...rest,
    id: "draw-page",
    slots: { ...placed.slots, root: ["@matomezu/base:page-font", "@matomezu/base:draw-page"] },
  }
}

// 画面が起動を止めたとき（ホストが足した追加プラグインのどれかを組めない）の UI マッピング: 根に起動エラーの画面だけを置く
export const STARTUP_ERROR_LAYOUT = defineLayout({
  id: "startup-error",
  slots: { root: ["@matomezu/base:startup-error"] },
  menus: {},
})
