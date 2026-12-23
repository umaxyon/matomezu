// model-trial の文言のスペイン語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ES_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Prueba de modelo",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Probar si el modelo de una IA puede trabajar con matomezu",
  "@matomezu/model-trial:Model trial result": "Resultado de la prueba de modelo",
  "@matomezu/model-trial:Start a model trial": "Iniciar una prueba de modelo",
  "@matomezu/model-trial:Record the progress of a model trial": "Registrar el progreso de una prueba de modelo",
  "@matomezu/model-trial:Reply in a model trial": "Responder en una prueba de modelo",
  "@matomezu/model-trial:End a model trial": "Terminar una prueba de modelo",
} as const satisfies Partial<Record<MessageKey, string>>
