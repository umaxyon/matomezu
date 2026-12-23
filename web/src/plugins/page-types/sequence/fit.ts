// シーケンス図が紙に入るか。入らなければ、縦と横のどちらがあふれたか（可変ページはいつも入る）
import type { CoreCatalog, ItemPage } from "../../../plugin-api"
import type { GrowSides, NO_GROW, SettingReader } from "../../base"
import { laidPage, type SequenceLayout } from "./layout"

export const overflowOf = (
  catalog: CoreCatalog,
  page: ItemPage,
  setting: SettingReader,
  grow: GrowSides | typeof NO_GROW,
): SequenceLayout["overflow"] => laidPage(catalog, page, { setting, grow })?.overflow ?? "none"
