// バックヤードの定義が、ほかのプラグインに許す事を見る所
import type { CoreCatalog } from "../core-catalog"
import { splitId } from "../names"

// バックヤード backyard に、アクション action（の id）を持つプラグインが新しいブックを作れるか: 持ち主のプラグインか、定義に othersMakeBooks を書いたバックヤード
export const makesBookIn = (catalog: CoreCatalog, backyard: string, action: string): boolean =>
  catalog.backyards.get(backyard)?.othersMakeBooks === true || splitId(backyard).owner === splitId(action).owner
