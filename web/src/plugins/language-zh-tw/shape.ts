// shape の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_SHAPE = {
  "@matomezu/shape:Rotate 90°": "旋轉 90°",
  "@matomezu/shape:Rounded": "圓角",
  "@matomezu/shape:Diamond": "菱形",
  "@matomezu/shape:Parallelogram": "平行四邊形",
  "@matomezu/shape:Parallelogram (reversed)": "平行四邊形（反向）",
  "@matomezu/shape:Trapezoid": "梯形",
  "@matomezu/shape:Trapezoid (reversed)": "梯形（反向）",
  "@matomezu/shape:Hexagon": "六邊形",
  "@matomezu/shape:Circle": "圓形",
  "@matomezu/shape:Star shape": "星形",
  "@matomezu/shape:Number circle": "編號圓圈",
  "@matomezu/shape:Caption outside": "標題在外側",
  "@matomezu/shape:Caption size": "標題大小",
  "@matomezu/shape:Add shape": "新增圖形",
  "@matomezu/shape:Edit shape": "編輯圖形",
  "@matomezu/shape:Cancel": "取消",
  "@matomezu/shape:Add": "新增",
  "@matomezu/shape:OK": "確定",
} as const satisfies Partial<Record<MessageKey, string>>
