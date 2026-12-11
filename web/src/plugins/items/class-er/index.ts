// クラス図・ER 図のプラグイン: クラスの箱とテーブルの箱（図面のページに置く）と、行の操作のアクション、箱と行のダイアログ、簡略表示かフル表示かのページの設定
import { defineBuiltin } from "../../../plugin-api/builtin"
import { ROW_ADD, ROW_MOVE, ROW_REMOVE, ROW_UPDATE } from "./actions"
import {
  CLASS,
  CLASS_ADD_DIALOG,
  CLASS_EDIT_DIALOG,
  CLASS_ER_DISPLAY,
  ROW_ADD_DIALOG,
  ROW_EDIT_DIALOG,
  TABLE,
  TABLE_ADD_DIALOG,
  TABLE_EDIT_DIALOG,
} from "./boxes"
import { BOX_ADD_ROW, BOX_DELETE_ROW, BOX_EDIT_ROW, BOX_MOVE_ROW } from "./commands"
import { kit } from "./kit"

export const CLASS_ER_PLUGIN = defineBuiltin(
  kit.plugin({
    title: "Class diagram and ER diagram",
    items: [CLASS, TABLE],
    settings: [CLASS_ER_DISPLAY],
    actions: [ROW_ADD, ROW_UPDATE, ROW_REMOVE, ROW_MOVE],
    commands: [BOX_ADD_ROW, BOX_EDIT_ROW, BOX_DELETE_ROW, BOX_MOVE_ROW],
    dialogs: [
      CLASS_ADD_DIALOG,
      CLASS_EDIT_DIALOG,
      TABLE_ADD_DIALOG,
      TABLE_EDIT_DIALOG,
      ROW_ADD_DIALOG,
      ROW_EDIT_DIALOG,
    ],
  }),
)

declare module "../../../core/catalog" {
  interface ItemTable {
    "@matomezu/class-er:shape-class": typeof CLASS
    "@matomezu/class-er:shape-table": typeof TABLE
  }
  interface ActionTable {
    "@matomezu/class-er:row-add": typeof ROW_ADD
    "@matomezu/class-er:row-update": typeof ROW_UPDATE
    "@matomezu/class-er:row-remove": typeof ROW_REMOVE
    "@matomezu/class-er:row-move": typeof ROW_MOVE
  }
  interface SettingTable {
    "@matomezu/class-er:display": typeof CLASS_ER_DISPLAY
  }
  interface MessageTable extends Readonly<typeof kit.messages> {}
  interface CommandTable {
    "@matomezu/class-er:box-add-row": typeof BOX_ADD_ROW
    "@matomezu/class-er:box-edit-row": typeof BOX_EDIT_ROW
    "@matomezu/class-er:box-delete-row": typeof BOX_DELETE_ROW
    "@matomezu/class-er:box-move-row": typeof BOX_MOVE_ROW
  }
  interface DialogTable {
    "@matomezu/class-er:class-add": typeof CLASS_ADD_DIALOG
    "@matomezu/class-er:class-edit": typeof CLASS_EDIT_DIALOG
    "@matomezu/class-er:table-add": typeof TABLE_ADD_DIALOG
    "@matomezu/class-er:table-edit": typeof TABLE_EDIT_DIALOG
    "@matomezu/class-er:row-add": typeof ROW_ADD_DIALOG
    "@matomezu/class-er:row-edit": typeof ROW_EDIT_DIALOG
  }
}
