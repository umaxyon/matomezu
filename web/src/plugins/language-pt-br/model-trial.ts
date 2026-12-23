// model-trial の文言のポルトガル語（ブラジル）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const PT_BR_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "Teste de modelo",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "Testar se o modelo de uma IA consegue trabalhar com o matomezu",
  "@matomezu/model-trial:Model trial result": "Resultado do teste de modelo",
  "@matomezu/model-trial:Start a model trial": "Iniciar um teste de modelo",
  "@matomezu/model-trial:Record the progress of a model trial": "Registrar o progresso de um teste de modelo",
  "@matomezu/model-trial:Reply in a model trial": "Responder em um teste de modelo",
  "@matomezu/model-trial:End a model trial": "Encerrar um teste de modelo",
} as const satisfies Partial<Record<MessageKey, string>>
