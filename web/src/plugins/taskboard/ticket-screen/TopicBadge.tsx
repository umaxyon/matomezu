// チケット履歴の題のバッヂ: 題の名前を、題の色の役割の字と、その色を薄く敷いた地で見せる。アンサーシートの行は「クエスチョン」。
// 題が taskboard の題の表に無ければ、色を付けず、題の id の終わりを名前にする
import { useMessages } from "../../../plugin-api/ui"
import { kit } from "../kit"
import { TOPICS } from "../ticket-history"
import styles from "./TopicBadge.module.css"
import { topicColor, topicTail } from "./view"

// 題 topic の名前（表に無い題は id の終わり）
export function useTopicName(topic: string): string {
  const t = useMessages(kit)
  const look = TOPICS[topic]
  return look ? t(look.name) : topicTail(topic)
}

export function TopicBadge({ topic }: { topic: string }) {
  return <Badge name={useTopicName(topic)} color={topicColor(topic)} />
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
