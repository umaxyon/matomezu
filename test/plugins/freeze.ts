// アクション stopped を止める認可ステップ（題は「凍結」）だけを持つ追加プラグイン: 断りの訳が画面に出るかを確かめるテストで使う
import { defineMessages } from "../../web/src/core/i18n/messages"
import { pluginKit } from "../../web/src/store/kit"
import { definePluginUi } from "../../web/src/ui/plugin"

export function freezePlugin(stopped: readonly string[]) {
  const kit = pluginKit("@ex/freeze", defineMessages({ Frozen: { en: "Frozen", ja: "凍結" } }))
  return definePluginUi(
    kit.plugin({
      permissions: [
        kit.definePermission({
          id: "freeze",
          title: "Frozen",
          aiDescription: "it is frozen",
          denies: ({ action }) => stopped.includes(action.id),
        }),
      ],
    }),
    {},
  )
}
