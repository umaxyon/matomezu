// shape の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_SHAPE = {
  "@matomezu/shape:Rotate 90°": "Um 90° drehen",
  "@matomezu/shape:Rounded": "Abgerundet",
  "@matomezu/shape:Diamond": "Raute",
  "@matomezu/shape:Parallelogram": "Parallelogramm",
  "@matomezu/shape:Parallelogram (reversed)": "Parallelogramm (umgekehrt)",
  "@matomezu/shape:Trapezoid": "Trapez",
  "@matomezu/shape:Trapezoid (reversed)": "Trapez (umgekehrt)",
  "@matomezu/shape:Hexagon": "Sechseck",
  "@matomezu/shape:Circle": "Kreis",
  "@matomezu/shape:Star shape": "Sternform",
  "@matomezu/shape:Number circle": "Nummernkreis",
  "@matomezu/shape:Caption outside": "Beschriftung außen",
  "@matomezu/shape:Caption size": "Beschriftungsgröße",
  "@matomezu/shape:Add shape": "Form hinzufügen",
  "@matomezu/shape:Edit shape": "Form bearbeiten",
  "@matomezu/shape:Cancel": "Abbrechen",
  "@matomezu/shape:Add": "Hinzufügen",
  "@matomezu/shape:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
