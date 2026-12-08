// シェイプの見た目: 絵ごとのビューとアイコンと追加のダイアログ（どれも base の部品。編集のダイアログは base が結ぶ）
import { definePluginUi } from "../../../plugin-api/ui"
import { artUiOf } from "../../base/ui"
import { ART_PLUGIN } from "."
import { ARTS } from "./art"

export const ART_UI = definePluginUi(ART_PLUGIN, artUiOf(ARTS))
