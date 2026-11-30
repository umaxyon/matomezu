// レシーバーに送ってよいプラグイン（アクションの定義の receivesFrom）を当てる所
import type { ActionDef } from "../def/action"
import { splitId } from "../names"

// レシーバー action が、プラグイン plugin の送った 1 通を受けるか（receivesFrom。省けば同じプラグインだけ）
export function receivesFromPlugin(action: ActionDef, plugin: string): boolean {
  const from = action.receivesFrom ?? "own"
  if (from === "any") return true
  const own = splitId(action.id).owner ?? ""
  return plugin === own || (from !== "own" && from.includes(plugin))
}
