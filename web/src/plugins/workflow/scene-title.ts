// 画面と AI からの変更の頼みで使う場面の名前（確認と取り込みは Git の選択で変わる）
import { kit } from "./kit"
import type { Git, Scene } from "./settings"

const DELIVER_TITLES = {
  direct: kit.message("commit"),
  merge: kit.message("integrate"),
  pr: kit.message("submit"),
  none: kit.message("deliver"),
} as const satisfies Record<Git, string>
const SCENE_TITLES = {
  receive: kit.message("receive"),
  ask: kit.message("ask"),
  answer: kit.message("answer"),
  branch: kit.message("branch"),
  build: kit.message("build"),
  review: kit.message("review"),
  deliver: kit.message("deliver"),
  mergePR: kit.message("mergePR"),
  complete: kit.message("complete"),
  stall: kit.message("stall"),
  refresh: kit.message("refresh"),
  join: kit.message("join"),
  admin: kit.message("admin"),
  note: kit.message("note"),
  message: kit.message("message"),
} as const satisfies Record<Scene, string>
export const sceneTitle = (scene: Scene, git: Git | undefined) => {
  if (scene === "review" && git === "none") return kit.message("Result review")
  return scene === "deliver" && git ? DELIVER_TITLES[git] : SCENE_TITLES[scene]
}
