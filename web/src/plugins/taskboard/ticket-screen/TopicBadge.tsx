// チケット履歴の題のバッヂ: 題の名前を、題の色の役割の字と、その色を薄く敷いた地で見せる。起票の行は FILED（画面が足した行で、色は success）。アンサーシートの行は「クエスチョン」。
// 題が列挙 history-topic に無くなっていれば、色を付けず、題の id の終わりを名前にする
import { enumValuesOf } from "../../../plugin-api"
import { useCoreCatalog, useMessages, useT } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { HISTORY_TOPIC, type TopicData } from "../ticket-history"
import styles from "./TopicBadge.module.css"
import { FILED, topicColor, topicTail } from "./view"

// 題 topic の列挙の値の data（無ければ undefined）
export function useTopicData(topic: string): TopicData | undefined {
  const catalog = useCoreCatalog()
  return enumValuesOf(catalog, HISTORY_TOPIC.id).find(v => v.id === topic)?.data as TopicData | undefined
}

// 題 topic の名前（起票の行は「起票」。列挙から無くなった題は id の終わり）
export function useTopicName(topic: string): string {
  const t = useT()
  const own = useMessages(kit)
  const catalog = useCoreCatalog()
  const value = enumValuesOf(catalog, HISTORY_TOPIC.id).find(v => v.id === topic)
  return topic === FILED ? own("Filed") : value ? t(value.title) : topicTail(topic)
}

export function TopicBadge({ topic }: { topic: string }) {
  const color = topicColor(topic, useTopicData(topic))
  const name = useTopicName(topic)
  return <Badge name={name} color={color} />
}

// アンサーシートの行のバッヂ（「クエスチョン」。色は warn）
export function QuestionBadge() {
  const t = useMessages(kit)
  return <Badge name={t("Question")} color="warn" />
}

function Badge({ name, color }: { name: string; color: string | undefined }) {
  return (
    <span className={styles.topic} style={color ? { color: `var(--skin-palette-${color})` } : undefined}>
      {name}
    </span>
  )
}
