// model-trial の文言の中国語（簡体字）の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const ZH_CN_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "模型测试",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu": "测试 AI 的模型能否使用 matomezu 工作",
  "@matomezu/model-trial:Model trial result": "模型测试结果",
  "@matomezu/model-trial:Start a model trial": "开始模型测试",
  "@matomezu/model-trial:Record the progress of a model trial": "记录模型测试的进度",
  "@matomezu/model-trial:Reply in a model trial": "在模型测试中回复",
  "@matomezu/model-trial:End a model trial": "结束模型测试",
} as const satisfies Partial<Record<MessageKey, string>>
