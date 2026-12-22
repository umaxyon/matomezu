// ディレクトリ構成図の中身のアイコンとして、このタイプの絵の名前を足す（列挙 @matomezu/dir:node-icon の値。絵はこのプラグインの ui で結ぶ）
import { kit } from "./kit"

export const SEQUENCE_DIR_ICON = kit.defineEnumValue({
  id: "node-icon",
  enum: "@matomezu/dir:node-icon",
  title: "Sequence diagram",
  aiDescription: "A sequence diagram.",
  data: { kinds: ["file"] },
})
