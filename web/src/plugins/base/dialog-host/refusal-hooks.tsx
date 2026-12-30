// 変えたらすぐ書く入力Formの、アクションの断りの見せ方。断りの文言は、認可ステップが止めたならその名前、run が文言を添えていればその文言、どちらでもなければ「変えられなかった」
import type { MessageKey } from "../../../core/catalog"
import { useMessages } from "../../../ui/i18n"
import { NO_REFUSAL } from "../../../ui/plugin"
import { useCatalog } from "../../../ui/store-context"
import { useActions } from "../../../ui/view-hooks"
import { kit } from "../kit"
import { refusalMessage, refusalToast } from "../utils/refusal"

// 書いた答え・書かずに確かめた答え（書けなければ reason を持つ）
export type Done = {
  ok: boolean
  reason?: string
  kind?: string | symbol
  permission?: string | symbol
  message?: MessageKey
}

// 断り done の文言
function useRefusalMessage(): (done: Done) => MessageKey {
  const catalog = useCatalog().core
  return done => refusalMessage(catalog, { ...done, reason: done.reason ?? "" }, kit.message("Could not be changed"))
}

// 書いた答え done が断りなら、その文言をトーストで知らせる（書けたかを返す）
export function useToastRefused(): (done: Done) => boolean {
  const catalog = useCatalog().core
  const { showToast } = useActions()
  return done => {
    if (!done.ok)
      showToast(refusalToast(catalog, { ...done, reason: done.reason ?? "" }, kit.message("Could not be changed")))
    return done.ok
  }
}

// 書いた答えか書かずに確かめた答え done の、入力Formの下や選択肢に添える理由（訳した文。書けるなら NO_REFUSAL）。
// probe なら、確かめられない・認可ステップが止めた（並べる側がまとめて押せなくする）ときは、書けるとする
export function useRefusalText(): (done: Done, probe?: "probe") => string | typeof NO_REFUSAL {
  const t = useMessages(kit)
  const message = useRefusalMessage()
  return (done, probe) => {
    if (done.ok || (probe && done.reason !== "refused")) return NO_REFUSAL
    return t(message(done))
  }
}
