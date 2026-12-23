// model-trial の文言のフランス語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const FR_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Test de modèle",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Tester si le modèle d’une IA peut travailler avec matomezu",
  "@matomezu/model-trial:Model trial result": "Résultat du test de modèle",
  "@matomezu/model-trial:Start a model trial": "Démarrer un test de modèle",
  "@matomezu/model-trial:Record the progress of a model trial": "Enregistrer la progression d’un test de modèle",
  "@matomezu/model-trial:Reply in a model trial": "Répondre dans un test de modèle",
  "@matomezu/model-trial:End a model trial": "Terminer un test de modèle",
} as const satisfies Partial<Record<MessageKey, string>>
