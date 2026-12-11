// 紙の右クリックのメニューの「ディレクトリ構成図設定…」: 開いているディレクトリ構成図のページを、base のタイプの設定のダイアログで開く
import { typeSettingsCommand } from "../../base"
import { DIR } from "./dir"
import { kit } from "./kit"

export const DIR_SETTINGS = kit.defineCommand({
  id: "dir-settings",
  title: "Directory settings…",
  ...typeSettingsCommand(DIR.id),
})
