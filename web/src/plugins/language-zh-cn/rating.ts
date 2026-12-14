// rating の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_RATING = {
  "@matomezu/rating:Star rating": "星级评分",
  "@matomezu/rating:Color": "颜色",
  "@matomezu/rating:Step": "步长",
  "@matomezu/rating:Per star": "每颗星",
  "@matomezu/rating:Up to half": "最多半颗",
  "@matomezu/rating:Star rating {value} of {max}": "星级评分 {value}/{max}",
  "@matomezu/rating:Number": "数字",
  "@matomezu/rating:Number hidden": "隐藏",
  "@matomezu/rating:Number shown": "显示",
  "@matomezu/rating:Number of stars": "星数",
  "@matomezu/rating:Caption": "标题",
  "@matomezu/rating:Write caption": "编写标题",
  "@matomezu/rating:Star rating caption writing": "星级评分标题编写",
  "@matomezu/rating:OK": "确定",
  "@matomezu/rating:Cancel": "取消",
  "@matomezu/rating:Does not fit on the paper": "纸张放不下",
} as const satisfies Partial<Record<MessageKey, string>>
