// 台帳アセンブルのときの確かめが、ビルトインプラグインの物だけで決まる組を飛ばすための見分け

import type { CoreCatalog } from "../../../core/core-catalog"
import { splitId } from "../../../core/names"

// id の持ち主が追加プラグインか
export const ofAddedPlugin = (catalog: CoreCatalog, id: string): boolean =>
  !catalog.builtinPlugins.has(splitId(id).owner ?? "")
