// shape の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_SHAPE = {
  "@matomezu/shape:Rotate 90°": "Girar 90°",
  "@matomezu/shape:Rounded": "Redondeado",
  "@matomezu/shape:Diamond": "Rombo",
  "@matomezu/shape:Parallelogram": "Paralelogramo",
  "@matomezu/shape:Parallelogram (reversed)": "Paralelogramo (invertido)",
  "@matomezu/shape:Trapezoid": "Trapecio",
  "@matomezu/shape:Trapezoid (reversed)": "Trapecio (invertido)",
  "@matomezu/shape:Hexagon": "Hexágono",
  "@matomezu/shape:Circle": "Círculo",
  "@matomezu/shape:Star shape": "Estrella",
  "@matomezu/shape:Number circle": "Círculo numerado",
  "@matomezu/shape:Caption outside": "Leyenda fuera",
  "@matomezu/shape:Caption size": "Tamaño de la leyenda",
  "@matomezu/shape:Add shape": "Agregar forma",
  "@matomezu/shape:Edit shape": "Editar forma",
  "@matomezu/shape:Cancel": "Cancelar",
  "@matomezu/shape:Add": "Agregar",
  "@matomezu/shape:OK": "Aceptar",
} as const satisfies Partial<Record<MessageKey, string>>
