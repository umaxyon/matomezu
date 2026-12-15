// 接点ハンドルのプラグイン状態: 接点ハンドルから最後に引いたつなぐものの id（次のメニューで先頭に出す。窓ごと）
import { kit } from "../kit"

export const LAST_CONNECTOR = kit.definePluginStateOf<string>()({ id: "last-connector", scope: "window" })
