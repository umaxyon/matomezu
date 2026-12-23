// 書庫が対象のアクションを行う関数: 断られたら断りをトーストに出す（refused は、断りの理由が無いときの文言。同じ名前の物が在って断られたら、原因を 2 行目に出す）。
// 行えたか常駐へ送ったら then を呼ぶ（送ったなら、断りのトーストは常駐の答えで）
import { useCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { whenAnswered } from "../utils/performed"
import { libraryRefusalToast } from "./refused-toast"

export function useLibraryPerform(): (
  action: string,
  args: unknown,
  refused: Parameters<typeof kit.message>[0],
  then?: () => void,
) => void {
  const { performById, showToast } = useActions()
  const catalog = useCatalog().core
  return (action, args, refused, then) => {
    const done = performById(action, args)
    // 常駐へ送ったなら、答えを待たずに then を呼ぶ（断られたら、断りのトーストで知らせる）
    if (done.ok) then?.()
    whenAnswered(done, settled => {
      if (!settled.ok) showToast(libraryRefusalToast(catalog, settled, kit.message(refused)))
    })
  }
}
