// 説明の見せ方の設定のコンポーネント（設定の項目 notes のビュー）: 1 つの行に、説明を出すかのスイッチと、「・・・」を付けるかと区切り線を引くかのスイッチ（説明を出すときだけ押せる）。既定の値に戻すと、ページに書いた値を消す

import { type SettingControlProps, useMessages } from "../../../plugin-api/ui"
import { settingOr } from "../../base"
import { LinePart, SettingLine, Switch } from "../../base/ui"
import { kit } from "./kit"
import { NOTE_DEFAULT, type NoteLook } from "./notes"

export function NoteSetting({ label, help, value, inherited, onChange, onReset }: SettingControlProps<NoteLook>) {
  const t = useMessages(kit)
  const fallback = settingOr(inherited, NOTE_DEFAULT)
  const look = settingOr(value, fallback)
  const change = (patch: Partial<NoteLook>) => {
    const next = { ...look, ...patch }
    const same = next.shown === fallback.shown && next.dots === fallback.dots && next.divider === fallback.divider
    if (same) onReset()
    else onChange(next)
  }
  return (
    <SettingLine label={label} help={help}>
      <Switch label={label} checked={look.shown} onChange={shown => change({ shown })} />
      <LinePart label={t("Dots row")}>
        <Switch
          label={t("Dots before descriptions")}
          checked={look.dots}
          disabled={!look.shown}
          onChange={dots => change({ dots })}
        />
      </LinePart>
      <LinePart label={t("Divider row")}>
        <Switch
          label={t("Divider before descriptions")}
          checked={look.divider}
          disabled={!look.shown}
          onChange={divider => change({ divider })}
        />
      </LinePart>
    </SettingLine>
  )
}
