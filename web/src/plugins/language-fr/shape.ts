// shape の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_SHAPE = {
  "@matomezu/shape:Rotate 90°": "Pivoter de 90°",
  "@matomezu/shape:Rounded": "Arrondi",
  "@matomezu/shape:Diamond": "Losange",
  "@matomezu/shape:Parallelogram": "Parallélogramme",
  "@matomezu/shape:Parallelogram (reversed)": "Parallélogramme (inversé)",
  "@matomezu/shape:Trapezoid": "Trapèze",
  "@matomezu/shape:Trapezoid (reversed)": "Trapèze (inversé)",
  "@matomezu/shape:Hexagon": "Hexagone",
  "@matomezu/shape:Circle": "Cercle",
  "@matomezu/shape:Star shape": "Étoile",
  "@matomezu/shape:Number circle": "Cercle numéroté",
  "@matomezu/shape:Caption outside": "Légende à l'extérieur",
  "@matomezu/shape:Caption size": "Taille de la légende",
  "@matomezu/shape:Add shape": "Ajouter une forme",
  "@matomezu/shape:Edit shape": "Modifier la forme",
  "@matomezu/shape:Cancel": "Annuler",
  "@matomezu/shape:Add": "Ajouter",
  "@matomezu/shape:OK": "OK",
} as const satisfies Partial<Record<MessageKey, string>>
