// コントロールセンターのコンテンツエリアを、プロジェクトの画面（タスクボードが見える所）にする関数を返すフック。
// コントロールセンターのコードは読まず、画面の場所に入れる宣言 content-area の id と値で土台に頼む（同じ値なら何も起きない）
import { useCallback } from "react"
import { useSetPluginStateById } from "../../plugin-api/ui"
import { CONTENT_AREA_STATE, CONTROL_CENTER_SCREEN, PROJECTS_AREA } from "./control-center-ids"

export function useShowProjectsArea(): () => void {
  const setPluginStateById = useSetPluginStateById()
  return useCallback(() => {
    setPluginStateById(CONTENT_AREA_STATE, PROJECTS_AREA, { screenDef: CONTROL_CENTER_SCREEN })
  }, [setPluginStateById])
}
