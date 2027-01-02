// 通しの結果とは別に、今配られている通常版を人が確かめたかを見る
import type { Checked } from "../../eval/environments/updates/page"
import { TARGETS, type Target } from "../../eval/environments/updates/targets"
import { git } from "../git-main"

export async function uncheckedDesktops(targets: readonly Target[], checked: Checked): Promise<string[]> {
  const desktops = targets.filter(t => t.ui === "desktop" && !t.ahead)
  const lines = await Promise.all(
    desktops.map(async t => {
      const recorded = checked[t.id]
      let current: string | undefined
      try {
        current = (await t.release()).version.trim()
      } catch {
        // 一つの配布元が応答しなくても、ほかの版は並べる
        current = undefined
      }
      if (current && current === recorded) return
      return `${t.ai} (${t.os})  配布中: ${current || "版が読めない"}  人の確認: ${recorded || "記録なし"}`
    }),
  )
  return lines.filter(line => line !== undefined)
}

export async function desktopProblem(
  repo: string,
  tip: string,
  targets: readonly Target[] = TARGETS,
): Promise<string | undefined> {
  // 作業中の記録で公開する版を確認済みにしない
  const path = "eval/environments/updates/checked.json"
  let checked: Checked
  try {
    checked = JSON.parse(git(repo, "show", `${tip}:${path}`))
    if (!checked || typeof checked !== "object" || Array.isArray(checked)) throw new Error()
  } catch {
    return `デスクトップ版の確認記録が読めない（${path}）`
  }
  const lines = await uncheckedDesktops(targets, checked)
  if (lines.length) return `人の確認が必要なデスクトップ版（${path}）:\n  ${lines.join("\n  ")}`
}
