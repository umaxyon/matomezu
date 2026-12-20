// 作例のフック
import { useCallback } from "react"
import { NO_STATE } from "../../../core/def/plugin-state"
import { systemFolderOf } from "../../../core/folders-tree"
import { useReadPluginState, useResetPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useCatalog, useReadState } from "../../../ui/store-context"
import { kit } from "../kit"
import { useLandmarkPrepare } from "../landmark/landmarks"
import { putForLandmark } from "../landmark/prepared-value"
import { LIBRARY_FOLDER, LIBRARY_PICKED } from "../library/state"
import { examplesOf } from "./examples"
import { EXAMPLES_FOLDER } from "./examples-folder"
import { SAMPLE_LOOK_LANDMARK } from "./landmark"

// サンプルのフォルダで大きく出す作例のランドマーク（landmark.ts）の準備を、書庫の画面の根の要素に結ぶ ref。
// 準備は、書庫にサンプルのフォルダを開き、最初の作例を選んで大きく出す（スポットを離れると、入れた値のままなら前に戻す）
export function useSampleLookPrepare<E extends HTMLElement>(): (el: E | null) => void {
  const catalog = useCatalog().core
  const read = useReadState()
  const readFolder = useReadPluginState(kit, LIBRARY_FOLDER)
  const setFolder = useSetPluginState(kit, LIBRARY_FOLDER)
  const readPicked = useReadPluginState(kit, LIBRARY_PICKED)
  const setPicked = useSetPluginState(kit, LIBRARY_PICKED)
  const resetPicked = useResetPluginState(kit, LIBRARY_PICKED)
  const prepare = useCallback(() => {
    const folder = Object.values(read().folders).find(f => systemFolderOf(f) === EXAMPLES_FOLDER.id)
    const first = examplesOf(catalog)[0]
    if (!folder || !first) return () => {}
    const backFolder = putForLandmark(() => readFolder(), setFolder, folder.id)
    const backPicked = putForLandmark<string | typeof NO_STATE>(
      () => readPicked(),
      v => (v === NO_STATE ? resetPicked() : setPicked(v)),
      first.def.id,
    )
    return () => {
      backPicked()
      backFolder()
    }
  }, [catalog, read, readFolder, setFolder, readPicked, setPicked, resetPicked])
  return useLandmarkPrepare<E>(SAMPLE_LOOK_LANDMARK.id, prepare)
}
