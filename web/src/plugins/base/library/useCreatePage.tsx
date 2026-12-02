// 書庫でページを作る関数: アクション page-create（replaces を言えば page-create-over）でフォルダ folder（書庫ホーム・フォルダ・ブック・ブックの外のバインダ）にページを作り、
// 出来た物（バインダを作ったらそのバインダ、ほかはページ）が、書庫の画面で開いているフォルダの直下に在れば、それを選ぶ。断られたら、断りをトーストに出す。
// 作れたかで then を呼ぶ（常駐へ送ったなら、常駐の答えで）

import { placeOf } from "../../../core/entries"
import type { ArgsOf } from "../../../core/perform"
import { useReadPluginState, useSetPluginState } from "../../../ui/plugin-state-hooks"
import { useCatalog, useReadState } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import type { PAGE_ADD } from "../pages/page-add"
import { refusalMessage } from "../utils"
import { whenAnswered } from "../utils/performed"
import { titleTaken } from "../utils/refusal"
import { openedFolderOf } from "./library-rows"
import { PAGE_CREATE, PAGE_CREATE_OVER } from "./page-create"
import { LIBRARY_FOLDER, LIBRARY_PICKED } from "./state"
import { NO_DESKS } from "./workdesk-rows"

// replaces は、書庫ホーム・フォルダの直下で同じ名前の物を上書きするとき、消えると利用者が確かめた物の id（page-create-over の replaces）
export type CreatePageArgs = ArgsOf<typeof PAGE_ADD.id> & { replaces?: string }

export function useCreatePage(): (folder: string, args: CreatePageArgs, then?: (made: boolean) => void) => void {
  const { perform, showToast } = useActions()
  const catalog = useCatalog().core
  const read = useReadState()
  const readOpened = useReadPluginState(kit, LIBRARY_FOLDER)
  const pick = useSetPluginState(kit, LIBRARY_PICKED)
  return (folder, { replaces, ...args }, then) => {
    const done =
      replaces === undefined
        ? perform(PAGE_CREATE.id, { ...args, folder })
        : perform(PAGE_CREATE_OVER.id, { ...args, folder, replaces })
    whenAnswered(done, settled => {
      if (!settled.ok) {
        const refused = kit.message("Could not create")
        showToast(
          titleTaken(settled)
            ? { kind: "warn", message: refused, detail: { message: kit.message("The name is taken") } }
            : { kind: "warn", message: refusalMessage(catalog, settled, refused) },
        )
        return then?.(false)
      }
      const made = settled.result.binder ?? settled.result.page
      const { folders } = read()
      // 作業机の下には作れないので、作業机は渡さない
      if (placeOf(folders, made)?.holder.id === openedFolderOf(folders, readOpened(), NO_DESKS)) pick(made)
      then?.(true)
    })
  }
}
