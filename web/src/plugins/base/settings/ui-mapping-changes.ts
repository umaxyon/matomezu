// 利用者の UI マッピングの差分の利用者の設定の項目: 並べ替え・隠せるスロットとメニューの id → 並び（order）と隠す物（hidden）。既定の UI マッピングへの差分で、
// 今のインスタンスに無い id も残す（プラグインを戻せばまた効く）。土台は role で読み、画面が UI マッピングに重ねる（ui/arrangement.ts）
import { z } from "zod"
import { kit } from "../kit"

export const UI_MAPPING_CHANGES = kit.defineSetting({
  id: "ui-mapping-changes",
  title: "UI mapping changes",
  schema: z.record(
    z.string(),
    z.object({ order: z.array(z.string()).optional(), hidden: z.array(z.string()).optional() }),
  ),
  default: {},
  role: "ui-mapping-changes",
  userOnly: true, // 利用者だけが変える（AI やプラグインに、利用者の見る物を隠させない）
})
