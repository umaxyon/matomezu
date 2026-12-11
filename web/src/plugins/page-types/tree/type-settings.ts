// 紙の右クリックのメニューの「ツリー設定…」: 開いているツリーのページを、base のタイプの設定のダイアログで開く
import { typeSettingsCommand } from "../../base"
import { kit } from "./kit"
import { TREE } from "./tree"

export const TREE_SETTINGS = kit.defineCommand({
  id: "tree-settings",
  title: "Tree settings…",
  ...typeSettingsCommand(TREE.id),
})
