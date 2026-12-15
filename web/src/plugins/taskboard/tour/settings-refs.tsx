// 「タスクボード」の使い方のツアーの、プロジェクト設定のスポット。ランドマークの準備は、見せる所（プラグイン状態 TOUR_SETTINGS）を替えるだけで、
// 入っている間、タスクボードがツアー用のプロジェクトの設定を開き（useTourSettings）、設定がその所を見せ、外れたら自分で閉じる（useSettingsTour）
import { useCallback, useEffect, useRef } from "react"
import { NO_STATE } from "../../../plugin-api"
import { usePluginState, useReadPluginState, useResetPluginState, useSetPluginState } from "../../../plugin-api/ui"
import { NO_TOUR_DATA, putForLandmark, useLandmarkPrepare, useLandmarkRef } from "../../base/ui"
import { kit } from "../kit"
import { TOUR_SETTINGS, type TourSettings } from "./data"
import {
  SETTINGS_GENERAL_LANDMARK,
  SETTINGS_LANES_LANDMARK,
  SETTINGS_ROWS_LANDMARK,
  SETTINGS_TAGS_LANDMARK,
} from "./settings-landmarks"
import { useTourProject } from "./useTourProject"

// タスクボードの側: タスクボードの並びの根に結ぶ準備の ref を返し、見せる所が入ったら openSettings で設定を開く
export function useTourSettings(openSettings: (project: string) => void) {
  const project = useTourProject()
  const shown = usePluginState(kit, TOUR_SETTINGS)
  const read = useReadPluginState(kit, TOUR_SETTINGS)
  const set = useSetPluginState(kit, TOUR_SETTINGS)
  const reset = useResetPluginState(kit, TOUR_SETTINGS)
  const show = (at: TourSettings) => () =>
    project === NO_TOUR_DATA
      ? () => {}
      : putForLandmark<TourSettings | typeof NO_STATE>(read, v => (v === NO_STATE ? reset() : set(v)), at)
  const general = useLandmarkPrepare<HTMLDivElement>(SETTINGS_GENERAL_LANDMARK.id, show("general"))
  const rows = useLandmarkPrepare<HTMLDivElement>(SETTINGS_ROWS_LANDMARK.id, show("rows"))
  const tags = useLandmarkPrepare<HTMLDivElement>(SETTINGS_TAGS_LANDMARK.id, show("tags"))
  const lanes = useLandmarkPrepare<HTMLDivElement>(SETTINGS_LANES_LANDMARK.id, show("lanes"))
  const open = project !== NO_TOUR_DATA && shown !== NO_STATE
  // biome-ignore lint/correctness/useExhaustiveDependencies: 開くのは、見せる所が入ったときだけ（タブを替えるたびには開き直さない）
  useEffect(() => {
    if (open) openSettings(project)
  }, [open])
  return useCallback(
    (el: HTMLDivElement | null) => {
      for (const ref of [general, rows, tags, lanes]) ref(el)
    },
    [general, rows, tags, lanes],
  )
}

// 設定の側（project の設定）: ツアーが見せている所（見せていなければ undefined）と、設定の全体・ほかのプラグインの行に付ける ref
export function useSettingsTour(project: string, onClose: () => void) {
  const touring = useTourProject() === project
  const shown = usePluginState(kit, TOUR_SETTINGS)
  const at = touring && shown !== NO_STATE ? shown : undefined
  const refs = {
    general: useLandmarkRef<HTMLDivElement>(SETTINGS_GENERAL_LANDMARK.id),
    tags: useLandmarkRef<HTMLDivElement>(SETTINGS_TAGS_LANDMARK.id),
    lanes: useLandmarkRef<HTMLDivElement>(SETTINGS_LANES_LANDMARK.id),
  }
  const rowsLandmark = useLandmarkRef<HTMLDivElement>(SETTINGS_ROWS_LANDMARK.id)
  const rows = useRef<HTMLDivElement | null>(null)
  const rowsRef = useCallback(
    (el: HTMLDivElement | null) => {
      rows.current = el
      rowsLandmark(el)
    },
    [rowsLandmark],
  )
  useEffect(() => {
    if (at === "rows") rows.current?.scrollIntoView({ block: "center" })
  }, [at])
  // ツアーが開いた設定は、ツアーが見せ終えたら閉じる
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current && at === undefined) onClose()
    opened.current = at !== undefined
  }, [at, onClose])
  return {
    at,
    whole: at === undefined || at === "rows" ? undefined : refs[at],
    rows: touring ? rowsRef : undefined,
  }
}
