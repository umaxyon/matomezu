// ステージのビューが開くスロットの名前（base の ui.tsx で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

// ステージの中のレイヤー（ステージのビューが開く）。並べた順に下から重ねる。紙の座標で描くレイヤーは PaperFrame の中に描く。何も渡さない
export const BOOK_LAYERS = kit.name("book-layers")
