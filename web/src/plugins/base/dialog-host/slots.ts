// ダイアログの置き場のスロットの名前（base の ui で、core/catalog.ts の SlotTable に書き足す）
import { kit } from "../kit"

// ダイアログの中身に重ねるレイヤー（鳥の道具・スタンドなど。ダイアログの枠が開く）。並べた順に下から重ねる。何も受け取らない
export const DIALOG_LAYERS = kit.name("dialog-layers")
