// model-trial の文言の韓国語の訳（文言の鍵 → 訳）
import type { MessageKey } from "../../plugin-api"

export const KO_MODEL_TRIAL = {
  "@matomezu/model-trial:Model trial": "모델 테스트",
  "@matomezu/model-trial:Try whether an AI's model can work with matomezu":
    "AI 모델이 matomezu에서 작업할 수 있는지 시험합니다",
  "@matomezu/model-trial:Model trial result": "모델 테스트 결과",
  "@matomezu/model-trial:Start a model trial": "모델 테스트 시작",
  "@matomezu/model-trial:Record the progress of a model trial": "모델 테스트 진행 상황 기록",
  "@matomezu/model-trial:Reply in a model trial": "모델 테스트에서 답장",
  "@matomezu/model-trial:End a model trial": "모델 테스트 종료",
} as const satisfies Partial<Record<MessageKey, string>>
