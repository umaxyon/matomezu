// 鳥の配色を選ぶ並び（見本の色を押して選ぶ）と、選んでいる配色の名前。参加を受け入れるダイアログと、鳥の配色を変えるダイアログが使う
import type { ReactNode } from "react"
import { useMessages } from "../../../ui/i18n"
import type { Bird } from "../birds"
import { BIRD_PALETTES, originalPalette, PALETTE_TITLES } from "../birds/colors"
import { kit } from "../kit"
import styles from "./Participant.module.css"

type PaletteTitle = (typeof PALETTE_TITLES)[keyof typeof PALETTE_TITLES]
const paletteTitle = (id: string): PaletteTitle | undefined => PALETTE_TITLES[id as keyof typeof PALETTE_TITLES]

// 鳥 bird の、選んでいる配色 palette（BIRD_PALETTES の id。無ければ鳥の元の配色を選んでいる）と、見本を押したときに呼ぶ onPick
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
  const value = palette ?? originalPalette(bird)
  const shownTitle = paletteTitle(value)
  return (
    <>
      <fieldset className={styles.picks} aria-label={t("Palette")}>
        {BIRD_PALETTES.map(p => (
          <Pick
            key={p.id}
            title={t(PALETTE_TITLES[p.id as keyof typeof PALETTE_TITLES])}
            checked={p.id === value}
            onPick={() => onPick(p.id)}
            group="palette"
          >
            <span
              className={styles.swatch}
              style={{
                background: `linear-gradient(135deg, ${p.colors.flag} 0 34%, ${p.colors.feather} 34% 67%, ${p.colors.inner} 67%)`,
              }}
            />
          </Pick>
        ))}
      </fieldset>
      <p className={styles.paletteName}>{shownTitle ? t(shownTitle) : ""}</p>
    </>
  )
}

// 選択肢 1 つ（中は見えないラジオボタン）
export function Pick({
  title,
  checked,
  onPick,
  group,
  children,
}: {
  title: string
  checked: boolean
  onPick: () => void
  group: string
  children: ReactNode
}) {
  return (
    <label className={styles.pick} title={title}>
      <input
        type="radio"
        className={styles.radio}
        name={group}
        aria-label={title}
        checked={checked}
        onChange={onPick}
      />
      {children}
    </label>
  )
}
