// 置こうとしている物を、押したときでなく離したときに置く間の印（ステージごと）: ドラッグで運んで置く物（スクラップのプレビューから掴んだスクラップなど）を置こうとしている間だけ true。
// 立てて下ろすのは運ぶ側（スクラップのプレビュー。scrap/carry.tsx）で、ページのビュー（紙・slide のレイヤー）は、立っている間は離した所で、押したときと同じ置くコマンドを呼ぶ
import { kit } from "../kit"

export const PLACES_ON_RELEASE = kit.definePluginStateOf<boolean>()({
  id: "places-on-release",
  scope: "stage",
  default: false,
})
