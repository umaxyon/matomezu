// 鳥の配色を選ぶ並び（見本の色を押して選ぶ）と、選んでいる配色の名前。参加を受け入れるダイアログと、鳥の配色を変えるダイアログが使う。
// 見本は機能台帳の配色の値（入った順）。並びは決まった高さを超えると中で動かす。機能台帳に無い配色のときは、どれも選ばず、名前の所に「知らない配色」と値の id
import { useId, useMemo } from "react"
import { useMessages, useT } from "../../../ui/i18n"
import { useCatalog } from "../../../ui/store-context"
import type { Bird } from "../birds"
import { originalPalette } from "../birds"
import { birdPalettesOf } from "../birds/colors"
import { kit } from "../kit"
import styles from "./Participant.module.css"
import { Pick } from "./Pick"

// 鳥 bird の、選んでいる配色 palette（配色の値の id。無ければ鳥の元の配色を選んでいる）と、見本を押したときに呼ぶ onPick
export function BirdPalettePicks({
  bird,
  palette,
  onPick,
}: {
  bird: Bird
  palette: string | undefined
  onPick: (palette: string) => void
}) {
  const t = useMessages(kit)
  const titleOf = useT() // 値の名前は、値を足したプラグインの文言の鍵
  const catalog = useCatalog().core
  const palettes = useMemo(() => birdPalettesOf(catalog), [catalog])
  const group = useId()
  const value = palette ?? originalPalette(catalog, bird)
  const shown = palettes.find(p => p.id === value)
  return (
    <>
      <fieldset className={`${styles.picks} ${styles.palettePicks}`} aria-label={t("Palette")}>
        {palettes.map(p => (
          <Pick key={p.id} title={titleOf(p.title)} checked={p.id === value} onPick={() => onPick(p.id)} group={group}>
            <span
              className={styles.swatch}
              style={{
                background: `linear-gradient(135deg, ${p.colors.flag} 0 34%, ${p.colors.feather} 34% 67%, ${p.colors.inner} 67%)`,
              }}
            />
          </Pick>
        ))}
      </fieldset>
      <p className={styles.paletteName}>{shown ? titleOf(shown.title) : t("Unknown palette {id}", { id: value })}</p>
    </>
  )
}
