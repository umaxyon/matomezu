// shape の文言のイタリア語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const IT_SHAPE = {
  "@matomezu/shape:Rotate 90°": "Ruota di 90°",
  "@matomezu/shape:Rounded": "Arrotondato",
  "@matomezu/shape:Diamond": "Rombo",
  "@matomezu/shape:Parallelogram": "Parallelogramma",
  "@matomezu/shape:Parallelogram (reversed)": "Parallelogramma (inverso)",
  "@matomezu/shape:Trapezoid": "Trapezio",
  "@matomezu/shape:Trapezoid (reversed)": "Trapezio (inverso)",
  "@matomezu/shape:Hexagon": "Esagono",
  "@matomezu/shape:Circle": "Cerchio",
  "@matomezu/shape:Star shape": "Stella",
  "@matomezu/shape:Number circle": "Cerchio numerato",
  "@matomezu/shape:Caption outside": "Didascalia all'esterno",
  "@matomezu/shape:Caption size": "Dimensione didascalia",
  "@matomezu/shape:Add shape": "Aggiungi forma",
  "@matomezu/shape:Edit shape": "Modifica forma",
  "@matomezu/shape:Cancel": "Annulla",
  "@matomezu/shape:Add": "Aggiungi",
  "@matomezu/shape:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
