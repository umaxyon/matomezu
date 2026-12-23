// model-trial の文言の中国語（繁体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_TW_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "模型測試",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu": "測試 AI 的模型能否使用 matomezu 工作",
  "@matomezu/model-trial:Model trial result": "模型測試結果",
  "@matomezu/model-trial:Start a model trial": "開始模型測試",
  "@matomezu/model-trial:Record the progress of a model trial": "記錄模型測試的進度",
  "@matomezu/model-trial:Reply in a model trial": "在模型測試中回覆",
  "@matomezu/model-trial:End a model trial": "結束模型測試",
} as const satisfies Partial<Record<MessageKey, string>>
