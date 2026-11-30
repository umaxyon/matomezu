// 止めた所の印（ウィジェット stopped-mark。土台のスロット stopped に置く）: プラグインの描く物が描くときに投げて止めた所の真ん中に、
// 止めた事と、どのプラグインか（名乗った名前。無ければ id）の 2 行
import { useMessages, useT } from "../../../ui/i18n"
import { defineWidget } from "../../../ui/layout"
import { useInstance } from "../../../ui/store-context"
import { kit } from "../kit"
import styles from "./StoppedMark.module.css"

function StoppedMarkView({ plugin }: { plugin: string }) {
  const t = useMessages(kit)
  const tr = useT()
  const title = useInstance().plugins.find(p => p.id === plugin)?.title
  return (
    <div className={styles.stopped}>
      <span className={styles.title}>{t("⚠ Cannot be shown")}</span>
      <span>{t("An error occurred in {plugin}", { plugin: title ? tr(title) : plugin })}</span>
    </div>
  )
}

export const STOPPED_MARK = defineWidget({ id: kit.name("stopped-mark"), slots: ["stopped"], view: StoppedMarkView })
