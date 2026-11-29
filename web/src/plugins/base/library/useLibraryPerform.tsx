// 書庫が対象のアクションを行う関数: 断られたら断りをトーストに出す（refused は、断りの理由が無いときの文言。同じ名前の物が在って断られたら、原因を 2 行目に出す）。
// 行えたか常駐へ送ったら then を呼ぶ（送ったなら、断りのトーストは常駐の答えで）
import { useCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { refusalMessage } from "../utils"
import { whenAnswered } from "../utils/performed"
import { titleTaken } from "../utils/refusal"

export function useLibraryPerform(): (
  action: string,
  args: unknown,
  refused: Parameters<typeof kit.message>[0],
  then?: () => void,
) => void {
  const { perform, showToast } = useActions()
  const catalog = useCatalog().core
  const run = perform as (action: string, args: unknown) => Parameters<typeof whenAnswered<unknown>>[0]
  return (action, args, refused, then) => {
    const done = run(action, args)
    // 常駐へ送ったなら、答えを待たずに then を呼ぶ（断られたら、断りのトーストで知らせる）
    if (done.ok) then?.()
    whenAnswered(done, settled => {
      if (settled.ok) return
      if (titleTaken(settled))
        showToast({
          kind: "warn",
          message: kit.message(refused),
          detail: { message: kit.message("The name is taken") },
        })
      else showToast({ kind: "warn", message: refusalMessage(catalog, settled, kit.message(refused)) })
    })
  }
}
