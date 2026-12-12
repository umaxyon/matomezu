// AI に見せるワークルーム（利用者の設定の項目）: このホストの AI が list_workrooms で読む、このホストのワークルームを全部にするか、様子が最近変わった物だけにするか。
// 常駐が role で引き、利用者だけが変える（よそからの文に操られた AI が変えないよう）
import { z } from "zod"
import { LISTED_WORKROOMS } from "../../../core/settings"
import { kit } from "../kit"

export const LISTED_WORKROOMS_SETTING = kit.defineSetting({
  id: "listed-workrooms",
  title: "Workrooms shown to AIs",
  help: kit.message(
    "Show this host's AIs all of this host's workrooms, or only the 5 that changed last. Fewer saves context",
  ),
  schema: z.enum(LISTED_WORKROOMS),
  default: "all",
  role: "listed-workrooms",
  userOnly: true,
})
