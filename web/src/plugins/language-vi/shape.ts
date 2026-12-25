// shape の文言のベトナム語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const VI_SHAPE = {
  "@matomezu/shape:Rotate 90°": "Xoay 90°",
  "@matomezu/shape:Rounded": "Bo góc",
  "@matomezu/shape:Diamond": "Hình thoi",
  "@matomezu/shape:Parallelogram": "Hình bình hành",
  "@matomezu/shape:Parallelogram (reversed)": "Hình bình hành (ngược)",
  "@matomezu/shape:Trapezoid": "Hình thang",
  "@matomezu/shape:Trapezoid (reversed)": "Hình thang (ngược)",
  "@matomezu/shape:Hexagon": "Lục giác",
  "@matomezu/shape:Circle": "Hình tròn",
  "@matomezu/shape:Star shape": "Hình ngôi sao",
  "@matomezu/shape:Number circle": "Vòng tròn số",
  "@matomezu/shape:Caption outside": "Chú thích bên ngoài",
  "@matomezu/shape:Caption size": "Cỡ chú thích",
  "@matomezu/shape:Add shape": "Thêm hình",
  "@matomezu/shape:Edit shape": "Chỉnh sửa hình",
  "@matomezu/shape:Cancel": "Hủy",
  "@matomezu/shape:Add": "Thêm",
  "@matomezu/shape:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
