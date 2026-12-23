// この窓が進めている試験: 始めた窓が持つ（窓を読み直すと消え、その試験は中断になる）
import { kit } from "./kit"

export const RUNNING = kit.definePluginStateOf<{ readonly trials: readonly string[] }>()({
  id: "running",
  scope: "window",
})
