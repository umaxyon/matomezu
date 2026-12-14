// emoji の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_EMOJI = {
  "@matomezu/emoji:Emoji": "表情符號",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "從面板選取表情符號，或在任何文字欄位輸入 :name",
  "@matomezu/emoji:Open emoji panel": "開啟表情符號面板",
  "@matomezu/emoji:Recent emoji": "最近使用的表情符號",
  "@matomezu/emoji:Emoji skin tone": "表情符號膚色",
  "@matomezu/emoji:No skin tone": "無膚色",
  "@matomezu/emoji:Light skin tone": "淺膚色",
  "@matomezu/emoji:Medium-light skin tone": "中淺膚色",
  "@matomezu/emoji:Medium skin tone": "中等膚色",
  "@matomezu/emoji:Medium-dark skin tone": "中深膚色",
  "@matomezu/emoji:Dark skin tone": "深膚色",
  "@matomezu/emoji:Skin tone": "膚色",
  "@matomezu/emoji:Search": "搜尋",
  "@matomezu/emoji:Search results": "搜尋結果",
  "@matomezu/emoji:Recently used": "最近使用",
  "@matomezu/emoji:Smileys & emotion": "笑臉與情緒",
  "@matomezu/emoji:People & body": "人物與身體",
  "@matomezu/emoji:Animals & nature": "動物與自然",
  "@matomezu/emoji:Food & drink": "飲食",
  "@matomezu/emoji:Travel & places": "旅遊與地點",
  "@matomezu/emoji:Activities": "活動",
  "@matomezu/emoji:Objects": "物件",
  "@matomezu/emoji:Symbols": "符號",
  "@matomezu/emoji:Flags": "旗幟",
  "@matomezu/emoji:Loading emoji": "正在載入表情符號",
  "@matomezu/emoji:No emoji found": "找不到表情符號",
  "@matomezu/emoji:Cannot read emoji": "無法讀取表情符號",
} as const satisfies Partial<Record<MessageKey, string>>
