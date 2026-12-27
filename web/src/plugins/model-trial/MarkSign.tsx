// 印 1 つ: 試験項目・場面・条件の、判定の印と、試験中の進みの印（進み中は回る輪）
import type { MessageKey } from "../../plugin-api"
import { useMessages } from "../../plugin-api/ui"
import type { ProgressMark } from "./grade"
import { kit } from "./kit"
import styles from "./TrialVenue.module.css"
import { PROGRESS_MARK_WORDS, SCENE_MARK_WORDS } from "./words"
import type { SceneMark } from "./workflow-part"

// name は、印の読み上げの言葉を替えるとき（ワークフローの試験の場面）だけ渡す
export function MarkSign({ mark, name }: { mark: ProgressMark; name?: MessageKey }) {
  const t = useMessages(kit)
  const words = PROGRESS_MARK_WORDS[mark]
  return (
    <span className={styles.mark} data-mark={mark} role="img" aria-label={t(name ?? words.name)}>
      {mark === "working" ? <span className={styles.ring} /> : words.sign}
    </span>
  )
}

// ワークフローの試験の、試験中の場面の印
export function SceneProgressSign({ mark }: { mark: SceneMark | "working" | "waiting" }) {
  return mark === "working" || mark === "waiting" ? <MarkSign mark={mark} /> : <SceneMarkSign mark={mark} />
}

// ワークフローの試験の、場面の判定の印
export function SceneMarkSign({ mark }: { mark: SceneMark }) {
  return <MarkSign mark={mark === "excluded" ? "unreached" : mark} name={SCENE_MARK_WORDS[mark].name} />
}
