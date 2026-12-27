// 選んだ場面の下書きと保存してある設定から、ワークフローの画面が見せる値と保存する変更を求める
import { kit } from "./kit"
import { initial, promptText } from "./prompts"
import { sceneTitle } from "./scene-title"
import type { Edit } from "./screen"
import {
  applies,
  changed,
  enabled,
  isCommon,
  PROJECT_SCENES,
  promptLength,
  promptsFor,
  reviewTime,
  type Scene,
  type Settings,
  sameTarget,
  sceneGit,
  selected,
  type Target,
} from "./settings"

// local はそのプロジェクトの設定、shared は全プロジェクト共通の設定
export function sceneEdit(edit: Edit | undefined, local: Settings, shared: Settings) {
  const { scene, target, draft }: Edit = edit ?? { scene: "receive", draft: {} }
  const settings = isCommon(scene) ? shared : local
  // 別の窓から選択が変わっても、編集を始めたときの Git の文として扱う。
  const git = "git" in draft ? draft.git : sceneGit(scene, settings)
  const stale = git !== sceneGit(scene, settings) || !applies(settings, scene)
  const current = stale ? { ...settings, git } : settings
  const prompts = promptsFor(current, scene)
  const own = prompts.find(p => sameTarget(p.target, target))
  const value = draft.text === undefined ? own?.text : draft.text
  const inherited = selected(
    prompts.filter(p => p !== own),
    target,
  )
  const original = initial(
    { ...current, prOnly: draft.prOnly ?? current.prOnly, review: draft.review ?? current.review },
    scene,
  )
  const text = value ?? inherited?.text ?? original
  const change = {
    kind: "scene" as const,
    scene,
    git,
    target,
    text: !target && value === original ? null : (value ?? null),
    prOnly: draft.prOnly,
    on: draft.on ?? enabled(settings, scene),
    review: draft.review ?? settings.review ?? ("before" as const),
  }
  const preview = changed(settings, change) ?? settings
  const view = isCommon(scene) ? local : preview
  const review = reviewTime(view)
  return {
    scene,
    target,
    draft,
    settings,
    git,
    stale,
    prompts,
    value,
    inherited,
    editing: !target || value != null,
    text,
    length: promptLength(text),
    change,
    saved: promptText(current, scene, target),
    preview,
    view,
    review,
    // 前後どちらの確認も同じ文を使う。選んだ側だけを追う。
    selectedCard: edit && cardKey(edit.scene, review === "after" || (review === "both" && !!edit.after)),
    dirty: Object.keys(draft).length > 0,
  }
}

// 図のカードの見分け（確認は、取り込みの前と後の 2 枚になることがある）
export const cardKey = (scene: Scene, after: boolean) => (scene === "review" && after ? "review-after" : scene)

// 図に並べる場面（設定 view で使う物を、進む順に）
export function flowScenes(view: Settings): Scene[] {
  const review = reviewTime(view)
  const scenes: Scene[] = ["receive", "ask", "answer"]
  if (applies(view, "branch")) scenes.push("branch")
  scenes.push("build")
  if (review !== "after") scenes.push("review")
  if (applies(view, "deliver")) scenes.push("deliver")
  if (applies(view, "mergePR")) scenes.push("mergePR")
  if (review === "after" || review === "both") scenes.push("review")
  scenes.push("complete")
  return scenes
}

// 担当になったときに AI に渡る文の字数の合計
export const assignmentLength = (view: Settings, target: Target | undefined): number =>
  PROJECT_SCENES.reduce(
    (sum, s) => sum + (s !== "stall" && applies(view, s) && enabled(view, s) ? promptText(view, s, target).length : 0),
    0,
  )

// 画面での場面の名前（Git を使わないプロジェクトの確認は、結果の確認と呼ぶ）
export const shownTitle = (scene: Scene, view: Settings, local: Settings) =>
  scene === "review" && view.git === "none" ? kit.message("Result review") : sceneTitle(scene, local.git)
