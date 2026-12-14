// shape の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_SHAPE = {
  "@matomezu/shape:Rotate 90°": "90° 회전",
  "@matomezu/shape:Rounded": "둥근 사각형",
  "@matomezu/shape:Diamond": "마름모",
  "@matomezu/shape:Parallelogram": "평행사변형",
  "@matomezu/shape:Parallelogram (reversed)": "평행사변형 (반전)",
  "@matomezu/shape:Trapezoid": "사다리꼴",
  "@matomezu/shape:Trapezoid (reversed)": "사다리꼴 (반전)",
  "@matomezu/shape:Hexagon": "육각형",
  "@matomezu/shape:Circle": "원",
  "@matomezu/shape:Star shape": "별 모양",
  "@matomezu/shape:Number circle": "번호 원",
  "@matomezu/shape:Caption outside": "캡션을 바깥에",
  "@matomezu/shape:Caption size": "캡션 크기",
  "@matomezu/shape:Add shape": "도형 추가",
  "@matomezu/shape:Edit shape": "도형 편집",
  "@matomezu/shape:Cancel": "취소",
  "@matomezu/shape:Add": "추가",
  "@matomezu/shape:OK": "확인",
} as const satisfies Partial<Record<MessageKey, string>>
