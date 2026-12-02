// 入力補助パネルのスロットの名前（base の ui.tsx で、core/catalog.ts の表に書き足す）。窓の根（ウィジェット window）が開ける
import { kit } from "../kit"

// 入力Form に出す補助（絵文字のパネルなど）を名乗る物を置くスロット（何も描かない。ボタンとパネルは入力Form の側が描く）
export const TEXT_ASSISTS = kit.name("text-assists")
// 書いている所の前の字から、入力サジェストを出す物を置くスロット（何も描かない。入力サジェストは入力Form の側が描く）
export const TEXT_SUGGESTERS = kit.name("text-suggesters")
// 装飾のボックス（RichBar）に並べるボタンのスロット（太字・文字の色も、ここに置く）
export const RICH_BAR = kit.name("rich-bar")
