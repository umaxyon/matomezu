// 全方式の保存文と現在の初めの文を同じ行に並べ、消える専用の文も比較に残す。

import type { WORKFLOW_MESSAGES } from "./messages"
import { initial } from "./prompts"
import {
  applies,
  COMMON,
  COMMON_SCENES,
  enabled,
  guarded,
  guardsOf,
  PROJECT_SCENES,
  reviewTime,
  type Settings,
  sceneGit,
} from "./settings"

type Translate = (key: keyof typeof WORKFLOW_MESSAGES) => string
function rowsFor(t: Translate, s: Settings, writing: boolean) {
  const rows = new Map<string, { label: string; value: string }>()
  const add = (key: string, label: string, value: string) => rows.set(key, { label, value })
  const common = s.id === COMMON
  if (!common) {
    add("git", t("Git"), t(s.git ?? "Not set"))
    const saved = s.review ?? "before"
    add(
      "review",
      t("Timing"),
      t(reviewTime(s)) + (reviewTime(s) !== saved ? " · " + t("Stored") + " · " + t(saved) : ""),
    )
    add("pr", t("Short PR"), (s.git === "pr" ? "" : t("Inactive") + " · ") + t(s.prOnly ? "Until PR" : "Until merge"))
  }
  const on = (v: boolean) => t(v ? "On" : "Off")
  for (const scene of common ? COMMON_SCENES : PROJECT_SCENES) {
    if (scene !== "review")
      add(
        scene,
        t(scene),
        (applies(s, scene) ? "" : t("Inactive") + " · " + t("Stored") + " · ") + on(enabled(s, scene)),
      )
    for (const g of guardsOf(scene)) add(g, t(g), on(guarded(s, g)))
    const key = (git?: string, program?: string, model?: string) => JSON.stringify([scene, git, program, model])
    const label = (git?: Settings["git"]) => (git ? t(scene) + " · " + t(git) : t(scene))
    const git = sceneGit(scene, s)
    if (!writing && applies(s, scene))
      add(key(git), label(git) + " · " + t("Default"), t("Initial") + "\n" + initial(s, scene))
    for (const p of s.prompts) {
      if (p.scene !== scene) continue
      const who = p.target ? [p.target.program, p.target.model].filter(Boolean).join(" · ") : t("Default")
      add(
        key(p.git, p.target?.program, p.target?.model),
        (p.git !== git || !applies(s, scene) ? t("Inactive") + " · " : "") + label(p.git) + " · " + who,
        t("Customized") + "\n" + p.text,
      )
    }
  }
  return rows
}

export function comparisonRows(t: Translate, after: Settings, before?: Settings, changes?: boolean) {
  const right = rowsFor(t, after, !before)
  const left = before ? rowsFor(t, before, false) : new Map<string, { label: string; value: string }>()
  const keys = [...new Set([...left.keys(), ...right.keys()])].filter(
    k => !changes || left.get(k)?.value !== right.get(k)?.value || left.get(k)?.label !== right.get(k)?.label,
  )
  return { left, right, keys }
}
