// シーケンス図のプラグイン: シーケンス図のページのタイプと、そのプレゼンテーション・設定の項目・アクションとコマンド・道具の組・ライフラインの絵の列挙。
// テーマと紙の色の設定の項目とハンドの道具は、ほかのプラグインの定義を id で選ぶ（sequence.ts・tools.ts）
import { defineBuiltin } from "../../../plugin-api/builtin"
import * as actions from "./actions"
import * as commands from "./commands"
import { SEQUENCE_DIR_ICON } from "./dir-icon"
import { DRAW_CANCEL, DRAW_FRAMES, DRAW_KEYS, FRAME_DRAW } from "./frame-draw"
import {
  SEQUENCE_DRAFT,
  SEQUENCE_EDIT_CANCEL,
  SEQUENCE_EDIT_COMMIT,
  SEQUENCE_EDIT_KEY_SCOPE,
  SEQUENCE_EDIT_KEYS,
} from "./in-place"
import { kit } from "./kit"
import {
  type ICON_CLOUD,
  type ICON_DATABASE,
  type ICON_PERSON,
  type ICON_SCREEN,
  type ICON_SERVER,
  LIFELINE_ICON,
  LIFELINE_ICONS,
} from "./lifeline-icon"
import { LIFELINE_PICTURE_DIALOG, SEQUENCE, SEQUENCE_KEY_SCOPE, SEQUENCE_PRESENTATION } from "./sequence"
import { NUMBERS, REPEAT_NAMES } from "./settings"
import { EDIT_TOOL, SEQUENCE_TOOLS } from "./tools"
import { SEQUENCE_SETTINGS } from "./type-settings"

export const SEQUENCE_PLUGIN = defineBuiltin(
  kit.plugin({
    pageTypes: [SEQUENCE],
    dialogs: [LIFELINE_PICTURE_DIALOG],
    enums: [LIFELINE_ICON],
    enumValues: [...LIFELINE_ICONS, SEQUENCE_DIR_ICON],
    pluginStates: [SEQUENCE_DRAFT, FRAME_DRAW],
    presentations: [SEQUENCE_PRESENTATION],
    settings: [NUMBERS, REPEAT_NAMES],
    actions: [
      actions.STEP_ADD,
      actions.STEP_UPDATE,
      actions.STEP_REMOVE,
      actions.STEP_MOVE,
      actions.STEP_WRAP,
      actions.STEP_UNWRAP,
      actions.SECTION_ADD,
      actions.LIFELINE_ADD,
      actions.LIFELINE_UPDATE,
      actions.LIFELINE_REMOVE,
      actions.LIFELINE_MOVE,
    ],
    commands: [
      SEQUENCE_SETTINGS,
      commands.SELECT_MOVE,
      commands.CAPTION_WRITE,
      commands.ARROW_ADD,
      commands.REMARK_ADD,
      commands.TO_REPLY,
      commands.TO_CALL,
      commands.TO_LOOP,
      commands.TO_OPT,
      commands.WRAP_LOOP,
      commands.WRAP_OPT,
      commands.WRAP_ALT,
      commands.UNWRAP,
      commands.BRANCH_ADD,
      commands.LIFELINE_NEW,
      commands.LIFELINE_LOOK,
      commands.LIFELINE_COLOR,
      commands.LIFELINE_PICTURE,
      commands.DELETE,
      ...DRAW_FRAMES,
      DRAW_CANCEL,
      SEQUENCE_EDIT_COMMIT,
      SEQUENCE_EDIT_CANCEL,
    ],
    keys: [...commands.SEQUENCE_KEYS, ...DRAW_KEYS, ...SEQUENCE_EDIT_KEYS],
    keyScopes: [SEQUENCE_KEY_SCOPE, SEQUENCE_EDIT_KEY_SCOPE],
    tools: [EDIT_TOOL],
    toolSets: [SEQUENCE_TOOLS],
  }),
)

declare module "../../../core/catalog" {
  interface EnumTable {
    "@matomezu/sequence:lifeline-icon": typeof LIFELINE_ICON
  }
  interface EnumValueTable {
    "@matomezu/sequence:lifeline-icon-person": typeof ICON_PERSON
    "@matomezu/sequence:lifeline-icon-screen": typeof ICON_SCREEN
    "@matomezu/sequence:lifeline-icon-server": typeof ICON_SERVER
    "@matomezu/sequence:lifeline-icon-database": typeof ICON_DATABASE
    "@matomezu/sequence:lifeline-icon-cloud": typeof ICON_CLOUD
    "@matomezu/sequence:node-icon": typeof SEQUENCE_DIR_ICON
  }
  interface PageTypeTable {
    "@matomezu/sequence:sequence": typeof SEQUENCE
  }
  interface PresentationTable {
    "@matomezu/sequence:sequence": typeof SEQUENCE_PRESENTATION
  }
  interface SettingTable {
    "@matomezu/sequence:numbers": typeof NUMBERS
    "@matomezu/sequence:repeat-names": typeof REPEAT_NAMES
  }
  interface ActionTable {
    "@matomezu/sequence:step-add": typeof actions.STEP_ADD
    "@matomezu/sequence:step-update": typeof actions.STEP_UPDATE
    "@matomezu/sequence:step-remove": typeof actions.STEP_REMOVE
    "@matomezu/sequence:step-move": typeof actions.STEP_MOVE
    "@matomezu/sequence:step-wrap": typeof actions.STEP_WRAP
    "@matomezu/sequence:step-unwrap": typeof actions.STEP_UNWRAP
    "@matomezu/sequence:section-add": typeof actions.SECTION_ADD
    "@matomezu/sequence:lifeline-add": typeof actions.LIFELINE_ADD
    "@matomezu/sequence:lifeline-update": typeof actions.LIFELINE_UPDATE
    "@matomezu/sequence:lifeline-remove": typeof actions.LIFELINE_REMOVE
    "@matomezu/sequence:lifeline-move": typeof actions.LIFELINE_MOVE
  }
  interface CommandTable {
    "@matomezu/sequence:sequence-settings": typeof SEQUENCE_SETTINGS
    "@matomezu/sequence:select-move": typeof commands.SELECT_MOVE
    "@matomezu/sequence:caption-write": typeof commands.CAPTION_WRITE
    "@matomezu/sequence:arrow-add": typeof commands.ARROW_ADD
    "@matomezu/sequence:remark-add": typeof commands.REMARK_ADD
    "@matomezu/sequence:to-reply": typeof commands.TO_REPLY
    "@matomezu/sequence:to-call": typeof commands.TO_CALL
    "@matomezu/sequence:to-loop": typeof commands.TO_LOOP
    "@matomezu/sequence:to-opt": typeof commands.TO_OPT
    "@matomezu/sequence:wrap-loop": typeof commands.WRAP_LOOP
    "@matomezu/sequence:wrap-opt": typeof commands.WRAP_OPT
    "@matomezu/sequence:wrap-alt": typeof commands.WRAP_ALT
    "@matomezu/sequence:unwrap": typeof commands.UNWRAP
    "@matomezu/sequence:branch-add": typeof commands.BRANCH_ADD
    "@matomezu/sequence:lifeline-new": typeof commands.LIFELINE_NEW
    "@matomezu/sequence:lifeline-look": typeof commands.LIFELINE_LOOK
    "@matomezu/sequence:lifeline-color": typeof commands.LIFELINE_COLOR
    "@matomezu/sequence:lifeline-picture": typeof commands.LIFELINE_PICTURE
    "@matomezu/sequence:delete": typeof commands.DELETE
    "@matomezu/sequence:draw-loop": (typeof DRAW_FRAMES)[0]
    "@matomezu/sequence:draw-opt": (typeof DRAW_FRAMES)[1]
    "@matomezu/sequence:draw-alt": (typeof DRAW_FRAMES)[2]
    "@matomezu/sequence:draw-cancel": typeof DRAW_CANCEL
    "@matomezu/sequence:edit-commit": typeof SEQUENCE_EDIT_COMMIT
    "@matomezu/sequence:edit-cancel": typeof SEQUENCE_EDIT_CANCEL
  }
  interface DialogTable {
    "@matomezu/sequence:lifeline-picture": typeof LIFELINE_PICTURE_DIALOG
  }
  interface PluginStateTable {
    "@matomezu/sequence:in-place-draft": typeof SEQUENCE_DRAFT
    "@matomezu/sequence:frame-draw": typeof FRAME_DRAW
  }
  interface KeyScopeTable {
    "@matomezu/sequence:sequence": typeof SEQUENCE_KEY_SCOPE
    "@matomezu/sequence:in-place": typeof SEQUENCE_EDIT_KEY_SCOPE
  }
  interface ToolTable {
    "@matomezu/sequence:edit": typeof EDIT_TOOL
  }
  interface ToolSetTable {
    "@matomezu/sequence:sequence": typeof SEQUENCE_TOOLS
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
