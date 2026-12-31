// 古い版の画面のダイアログ: つなぎ直した常駐が窓を開いたときと別の版なら、閉じられないダイアログで読み込み直すよう促す。
// 版が違えば「{from} → {to}」、版が同じでデータの形が違えば（開発の版）「データの形が変わりました」、データをリストアしたなら「データがリストアされました」、配る画面だけ違えば「画面が新しくなりました」。送らずに捨てた操作があれば、その数を添える。
// 更新で AI のプログラムが matomezu のフックを止めていれば、その事と、直し方の在る所も添える
import { useMessages } from "../../../ui/i18n"
import { Blocking } from "../dialog-host/Confirm"
import { kit } from "../kit"
import { useHooksStopped, useReloadWindow, useStaleBuild } from "./hooks"

export function StaleBuildDialog() {
  const stale = useStaleBuild()
  const reload = useReloadWindow()
  const hooksStopped = useHooksStopped()
  const t = useMessages(kit)
  if (!stale) return null
  const { from, to, reason, dropped } = stale
  const why = {
    version: [t("{from} → {to}", { from: from.version, to: to.version })],
    form: [t("The data format changed")],
    restored: [],
    screen: [t("The screen was updated")],
  }[reason]
  return (
    <Blocking
      message={reason === "restored" ? t("The data was restored") : t("matomezu was updated")}
      detail={[
        ...why,
        ...(dropped > 0
          ? [t("{count} edits did not reach the server", { count: dropped }), t("They are lost when you reload")]
          : []),
        ...hooksStopped.flatMap(p => [
          t("{name} is not running matomezu's hooks", { name: p.title }),
          t("See how to fix it in Updates in the settings"),
        ]),
      ]}
      action={t("Reload the screen")}
      onAction={reload}
    />
  )
}
