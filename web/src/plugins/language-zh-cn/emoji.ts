// emoji の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_EMOJI = {
  "@matomezu/emoji:Emoji": "表情符号",
  "@matomezu/emoji:Pick emoji from a panel or with :name in any text field":
    "通过面板或在任意文本框中输入 :名称 来选择表情符号",
  "@matomezu/emoji:Open emoji panel": "打开表情符号面板",
  "@matomezu/emoji:Recent emoji": "最近使用的表情符号",
  "@matomezu/emoji:Emoji skin tone": "表情符号肤色",
  "@matomezu/emoji:No skin tone": "无肤色",
  "@matomezu/emoji:Light skin tone": "浅肤色",
  "@matomezu/emoji:Medium-light skin tone": "中浅肤色",
  "@matomezu/emoji:Medium skin tone": "中等肤色",
  "@matomezu/emoji:Medium-dark skin tone": "中深肤色",
  "@matomezu/emoji:Dark skin tone": "深肤色",
  "@matomezu/emoji:Skin tone": "肤色",
  "@matomezu/emoji:Search": "搜索",
  "@matomezu/emoji:Search results": "搜索结果",
  "@matomezu/emoji:Recently used": "最近使用",
  "@matomezu/emoji:Smileys & emotion": "笑脸与情感",
  "@matomezu/emoji:People & body": "人物与身体",
  "@matomezu/emoji:Animals & nature": "动物与自然",
  "@matomezu/emoji:Food & drink": "食物与饮料",
  "@matomezu/emoji:Travel & places": "旅行与地点",
  "@matomezu/emoji:Activities": "活动",
  "@matomezu/emoji:Objects": "物体",
  "@matomezu/emoji:Symbols": "符号",
  "@matomezu/emoji:Flags": "旗帜",
  "@matomezu/emoji:Loading emoji": "正在加载表情符号",
  "@matomezu/emoji:No emoji found": "未找到表情符号",
  "@matomezu/emoji:Cannot read emoji": "无法读取表情符号",
} as const satisfies Partial<Record<MessageKey, string>>
