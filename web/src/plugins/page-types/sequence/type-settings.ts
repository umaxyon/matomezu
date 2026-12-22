// 紙の右クリックのメニューの「シーケンス図設定…」: 開いているシーケンス図のページを、base のタイプの設定のダイアログで開く
import { typeSettingsCommand } from "../../base"
import { kit } from "./kit"
import { SEQUENCE } from "./sequence"

export const SEQUENCE_SETTINGS = kit.defineCommand({
  id: "sequence-settings",
  title: "Sequence diagram settings…",
  ...typeSettingsCommand(SEQUENCE.id),
})
