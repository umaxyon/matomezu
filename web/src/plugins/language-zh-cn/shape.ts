// shape の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_SHAPE = {
  "@matomezu/shape:Rotate 90°": "旋转 90°",
  "@matomezu/shape:Rounded": "圆角",
  "@matomezu/shape:Diamond": "菱形",
  "@matomezu/shape:Parallelogram": "平行四边形",
  "@matomezu/shape:Parallelogram (reversed)": "平行四边形（反向）",
  "@matomezu/shape:Trapezoid": "梯形",
  "@matomezu/shape:Trapezoid (reversed)": "梯形（反向）",
  "@matomezu/shape:Hexagon": "六边形",
  "@matomezu/shape:Circle": "圆",
  "@matomezu/shape:Star shape": "星形",
  "@matomezu/shape:Number circle": "编号圆",
  "@matomezu/shape:Caption outside": "外置标题",
  "@matomezu/shape:Caption size": "标题大小",
  "@matomezu/shape:Add shape": "添加图形",
  "@matomezu/shape:Edit shape": "编辑图形",
  "@matomezu/shape:Cancel": "取消",
  "@matomezu/shape:Add": "添加",
  "@matomezu/shape:OK": "确定",
} as const satisfies Partial<Record<MessageKey, string>>
