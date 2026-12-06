// アクションの断り done の、画面に出す文言（認可ステップが止めたならその名前、run が文言を添えていればその文言、どちらでもなければ「変えられなかった」）。
// トーストにはそのまま渡し、ほかの所では訳して出す
import type { MessageKey } from "../../../core/catalog"
import { useCatalog } from "../../../ui/store-context"
import { kit } from "../kit"
import { refusalMessage } from "../utils/refusal"

export function useRefusalMessage(): (done: Parameters<typeof refusalMessage>[1]) => MessageKey {
  const catalog = useCatalog().core
  return done => refusalMessage(catalog, done, kit.message("Could not be changed"))
}
