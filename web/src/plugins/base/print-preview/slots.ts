// 印刷区画のレイヤーが開くスロットの名前（base の ui.tsx で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

// 印刷区画 1 つの中のレイヤー（印刷プレビューと印刷と、ページ一覧のサムネイルが開く。SheetLayers.tsx）。並べた順に下から重ねる。渡すのは PrintSheetProps
export const SHEET_LAYERS = kit.name("sheet-layers")
