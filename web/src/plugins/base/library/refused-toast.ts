// 書庫のアクションの断りを知らせるトーストの値: 同じフォルダに同じ名前の物が在って断られたなら原因を 2 行目に出し、ほかは断りの文言を出す（refused は、断りの理由が無いときの文言）
import type { MessageKey } from "../../../core/catalog"
import type { CoreCatalog } from "../../../core/core-catalog"
import type { ToastInput } from "../../../store/state"
import { kit } from "../kit"
import { refusalToast, titleTaken } from "../utils/refusal"

export const libraryRefusalToast = (
  catalog: CoreCatalog,
  done: Parameters<typeof titleTaken>[0] & Parameters<typeof refusalToast>[1],
  refused: MessageKey,
): ToastInput =>
  titleTaken(done)
    ? { kind: "warn", message: refused, detail: { message: kit.message("The name is taken") } }
    : refusalToast(catalog, done, refused)
