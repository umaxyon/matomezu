// 開いている入力補助パネルの、base の窓ごとのプラグイン状態 text-assist: どの入力Form（TextTarget のキー）に、どの補助（スロット text-assists に置いたウィジェットの id）を開いているか（開いていなければ無い）
import { kit } from "../kit"

export interface OpenedTextAssist {
  field: string
  assist: string
}

export const TEXT_ASSIST_STATE = kit.definePluginStateOf<OpenedTextAssist>()({ id: "text-assist", scope: "window" })
