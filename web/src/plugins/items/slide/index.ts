// slide プラグイン: ページの slide（背景・本体）に置く描画シェイプと、置く・動かす・大きさを変える・項目を変える・重ねを変える・揃える・並べる・消すアクション。
// 置き場はページの slide で、ページのタイプが選ぶ（タイプの slide.allowed）。描いて操作を受けるレイヤー（book-layers）と、そのコマンドとキーも持つ
import { defineBuiltin } from "../../../plugin-api/builtin"
import {
  SLIDE_ALIGN,
  SLIDE_DISTRIBUTE,
  SLIDE_MOVE,
  SLIDE_PASTE,
  SLIDE_PLACE,
  SLIDE_REMOVE,
  SLIDE_REORDER,
  SLIDE_RESIZE,
  SLIDE_SPACE,
  SLIDE_UPDATE,
} from "./actions"
import { ON_SLIDE_CHECK } from "./check"
import {
  SLIDE_ALIGN_SELECTED,
  SLIDE_BACKWARD,
  SLIDE_COPY,
  SLIDE_CURVE_FINISH,
  SLIDE_CURVE_UNDO,
  SLIDE_CUT,
  SLIDE_DELETE,
  SLIDE_DISTRIBUTE_SELECTED,
  SLIDE_DROP,
  SLIDE_DUPLICATE,
  SLIDE_EDIT,
  SLIDE_FORWARD,
  SLIDE_KEYS,
  SLIDE_MOVE_TO,
  SLIDE_PASTE_AT,
  SLIDE_PASTE_CLIPBOARD,
  SLIDE_PUT,
  SLIDE_RESHAPE,
  SLIDE_SET,
  SLIDE_SET_BOX,
  SLIDE_TEXT_CANCEL,
  SLIDE_TO_BACK,
  SLIDE_TO_FRONT,
} from "./commands"
import { CURVE_DRAW, CURVE_POINT_PICK } from "./curve-draw"
import { kit } from "./kit"
import {
  PATTERN,
  type PATTERN_ARCS,
  type PATTERN_ASANOHA,
  type PATTERN_BIRDS,
  type PATTERN_DOTS,
  type PATTERN_GRADIENT,
  type PATTERN_GRID,
  type PATTERN_LEAVES,
  type PATTERN_NOTES,
  type PATTERN_SEIGAIHA,
  type PATTERN_SNOW,
  type PATTERN_SOLID,
  type PATTERN_STRIPES,
  PATTERN_VALUES,
  type PATTERN_WAVES,
} from "./pattern"
import { SLIDE_CURVE_KEY_SCOPE, SLIDE_KEY_SCOPE, SLIDE_TEXT_KEY_SCOPE } from "./scope"
import {
  type BLOCK_ARROW,
  type CALLOUT,
  type CURVE,
  type ELLIPSE,
  type FREE_LINE,
  type PATTERN_SHAPE,
  type RECTANGLE,
  SLIDE_INK,
  SLIDE_ITEMS,
  type STRAIGHT_LINE,
  type TEXT_FRAME,
} from "./slide"

export const SLIDE_PLUGIN = defineBuiltin(
  kit.plugin({
    items: [...SLIDE_ITEMS],
    tokens: [SLIDE_INK],
    enums: [PATTERN],
    enumValues: [...PATTERN_VALUES],
    actions: [
      SLIDE_PLACE,
      SLIDE_PASTE,
      SLIDE_MOVE,
      SLIDE_RESIZE,
      SLIDE_UPDATE,
      SLIDE_REORDER,
      SLIDE_ALIGN,
      SLIDE_DISTRIBUTE,
      SLIDE_SPACE,
      SLIDE_REMOVE,
    ],
    commands: [
      SLIDE_DROP,
      SLIDE_COPY,
      SLIDE_CUT,
      SLIDE_PASTE_AT,
      SLIDE_PASTE_CLIPBOARD,
      SLIDE_DUPLICATE,
      SLIDE_PUT,
      SLIDE_MOVE_TO,
      SLIDE_RESHAPE,
      SLIDE_SET,
      SLIDE_SET_BOX,
      SLIDE_EDIT,
      SLIDE_DELETE,
      SLIDE_CURVE_FINISH,
      SLIDE_CURVE_UNDO,
      SLIDE_TEXT_CANCEL,
      SLIDE_TO_FRONT,
      SLIDE_FORWARD,
      SLIDE_BACKWARD,
      SLIDE_TO_BACK,
      SLIDE_ALIGN_SELECTED,
      SLIDE_DISTRIBUTE_SELECTED,
    ],
    keys: SLIDE_KEYS,
    keyScopes: [SLIDE_KEY_SCOPE, SLIDE_CURVE_KEY_SCOPE, SLIDE_TEXT_KEY_SCOPE],
    pluginStates: [CURVE_DRAW, CURVE_POINT_PICK],
    checks: [ON_SLIDE_CHECK],
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/slide:slide-text": typeof TEXT_FRAME
    "@matomezu/slide:slide-callout": typeof CALLOUT
    "@matomezu/slide:slide-free-line": typeof FREE_LINE
    "@matomezu/slide:slide-curve": typeof CURVE
    "@matomezu/slide:slide-line": typeof STRAIGHT_LINE
    "@matomezu/slide:slide-ellipse": typeof ELLIPSE
    "@matomezu/slide:slide-rectangle": typeof RECTANGLE
    "@matomezu/slide:slide-block-arrow": typeof BLOCK_ARROW
    "@matomezu/slide:slide-pattern": typeof PATTERN_SHAPE
  }
  interface EnumTable {
    "@matomezu/slide:pattern": typeof PATTERN
  }
  interface EnumValueTable {
    "@matomezu/slide:pattern-arcs": typeof PATTERN_ARCS
    "@matomezu/slide:pattern-dots": typeof PATTERN_DOTS
    "@matomezu/slide:pattern-stripes": typeof PATTERN_STRIPES
    "@matomezu/slide:pattern-waves": typeof PATTERN_WAVES
    "@matomezu/slide:pattern-grid": typeof PATTERN_GRID
    "@matomezu/slide:pattern-solid": typeof PATTERN_SOLID
    "@matomezu/slide:pattern-gradient": typeof PATTERN_GRADIENT
    "@matomezu/slide:pattern-seigaiha": typeof PATTERN_SEIGAIHA
    "@matomezu/slide:pattern-leaves": typeof PATTERN_LEAVES
    "@matomezu/slide:pattern-asanoha": typeof PATTERN_ASANOHA
    "@matomezu/slide:pattern-snow": typeof PATTERN_SNOW
    "@matomezu/slide:pattern-notes": typeof PATTERN_NOTES
    "@matomezu/slide:pattern-birds": typeof PATTERN_BIRDS
  }
  interface ActionTable {
    "@matomezu/slide:slide-place": typeof SLIDE_PLACE
    "@matomezu/slide:slide-paste": typeof SLIDE_PASTE
    "@matomezu/slide:slide-move": typeof SLIDE_MOVE
    "@matomezu/slide:slide-resize": typeof SLIDE_RESIZE
    "@matomezu/slide:slide-update": typeof SLIDE_UPDATE
    "@matomezu/slide:slide-reorder": typeof SLIDE_REORDER
    "@matomezu/slide:slide-align": typeof SLIDE_ALIGN
    "@matomezu/slide:slide-distribute": typeof SLIDE_DISTRIBUTE
    "@matomezu/slide:slide-space": typeof SLIDE_SPACE
    "@matomezu/slide:slide-remove": typeof SLIDE_REMOVE
  }
  interface CommandTable {
    "@matomezu/slide:slide-drop": typeof SLIDE_DROP
    "@matomezu/slide:slide-copy": typeof SLIDE_COPY
    "@matomezu/slide:slide-cut": typeof SLIDE_CUT
    "@matomezu/slide:slide-paste-at": typeof SLIDE_PASTE_AT
    "@matomezu/slide:slide-paste-clipboard": typeof SLIDE_PASTE_CLIPBOARD
    "@matomezu/slide:slide-duplicate": typeof SLIDE_DUPLICATE
    "@matomezu/slide:slide-put": typeof SLIDE_PUT
    "@matomezu/slide:slide-move-to": typeof SLIDE_MOVE_TO
    "@matomezu/slide:slide-reshape": typeof SLIDE_RESHAPE
    "@matomezu/slide:slide-set": typeof SLIDE_SET
    "@matomezu/slide:slide-set-box": typeof SLIDE_SET_BOX
    "@matomezu/slide:slide-edit": typeof SLIDE_EDIT
    "@matomezu/slide:slide-delete": typeof SLIDE_DELETE
    "@matomezu/slide:slide-curve-finish": typeof SLIDE_CURVE_FINISH
    "@matomezu/slide:slide-curve-undo": typeof SLIDE_CURVE_UNDO
    "@matomezu/slide:slide-text-cancel": typeof SLIDE_TEXT_CANCEL
    "@matomezu/slide:slide-to-front": typeof SLIDE_TO_FRONT
    "@matomezu/slide:slide-forward": typeof SLIDE_FORWARD
    "@matomezu/slide:slide-backward": typeof SLIDE_BACKWARD
    "@matomezu/slide:slide-to-back": typeof SLIDE_TO_BACK
    "@matomezu/slide:slide-align": typeof SLIDE_ALIGN_SELECTED
    "@matomezu/slide:slide-distribute": typeof SLIDE_DISTRIBUTE_SELECTED
  }
  interface KeyScopeTable {
    "@matomezu/slide:slide": typeof SLIDE_KEY_SCOPE // slide のレイヤーで操作している間のキー
    "@matomezu/slide:curve": typeof SLIDE_CURVE_KEY_SCOPE // 曲線を描いている間のキー
    "@matomezu/slide:in-place": typeof SLIDE_TEXT_KEY_SCOPE // 文字枠の文字を書き換えている間のキー
  }
  interface PluginStateTable {
    "@matomezu/slide:curve-draw": typeof CURVE_DRAW
    "@matomezu/slide:curve-point-pick": typeof CURVE_POINT_PICK
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
}
