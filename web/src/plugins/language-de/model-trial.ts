// model-trial の文言のドイツ語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const DE_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Modelltest",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Testen, ob das Modell einer KI mit matomezu arbeiten kann",
  "@matomezu/model-trial:Model trial result": "Ergebnis des Modelltests",
  "@matomezu/model-trial:Start a model trial": "Modelltest starten",
  "@matomezu/model-trial:Record the progress of a model trial": "Fortschritt eines Modelltests festhalten",
  "@matomezu/model-trial:Reply in a model trial": "Im Modelltest antworten",
  "@matomezu/model-trial:End a model trial": "Modelltest beenden",
} as const satisfies Partial<Record<MessageKey, string>>
