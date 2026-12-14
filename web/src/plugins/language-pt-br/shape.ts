// shape の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_SHAPE = {
  "@matomezu/shape:Rotate 90°": "Girar 90°",
  "@matomezu/shape:Rounded": "Arredondado",
  "@matomezu/shape:Diamond": "Losango",
  "@matomezu/shape:Parallelogram": "Paralelogramo",
  "@matomezu/shape:Parallelogram (reversed)": "Paralelogramo (invertido)",
  "@matomezu/shape:Trapezoid": "Trapézio",
  "@matomezu/shape:Trapezoid (reversed)": "Trapézio (invertido)",
  "@matomezu/shape:Hexagon": "Hexágono",
  "@matomezu/shape:Circle": "Círculo",
  "@matomezu/shape:Star shape": "Estrela",
  "@matomezu/shape:Number circle": "Círculo numerado",
  "@matomezu/shape:Caption outside": "Legenda fora",
  "@matomezu/shape:Caption size": "Tamanho da legenda",
  "@matomezu/shape:Add shape": "Adicionar forma",
  "@matomezu/shape:Edit shape": "Editar forma",
  "@matomezu/shape:Cancel": "Cancelar",
  "@matomezu/shape:Add": "Adicionar",
  "@matomezu/shape:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
