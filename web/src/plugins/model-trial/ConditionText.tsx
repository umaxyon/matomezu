// 合格の条件 1 つの文（報告が 200 字以内、など）
import { useMessages, useSettings } from "../../plugin-api/ui"
import { numberText } from "../base"
import { EmojiText } from "../base/ui"
import { kit } from "./kit"
import { CONDITION_WORDS } from "./words"
import type { Condition } from "./workflow-part"

export function ConditionText({ condition }: { condition: Condition }) {
  const t = useMessages(kit)
  const { lang } = useSettings()
  const value = condition.kind === "within" ? numberText(condition.count, lang) : `“${condition.words}”`
  return (
    <span>
      <EmojiText text={t(CONDITION_WORDS[condition.kind], { value })} />
    </span>
  )
}
