// バーで模様の種類を選ぶ所: 今の模様（見本と名前）のボタンを押すと、模様の見本と名前の一覧がボタンの下に開き、押すとその模様に変わって閉じる。
// 一覧は機能台帳に入った順で、高くなりすぎないよう、決まった高さを超えるとスクロールする。機能台帳に無い模様のときは、ボタンに「知らない模様」と値の id
import { useRef, useState } from "react"
import type { CoreCatalog } from "../../../../plugin-api"
import { enumValuesOf } from "../../../../plugin-api"
import { useMessages, useT } from "../../../../plugin-api/ui"
import { Bubble, type BubbleAt, belowOf } from "../../../base/ui"
import { kit } from "../kit"
import { PatternSvg } from "../PatternView"
import { DENSITY_SCALE, PATTERN, PATTERN_DOTS, type PatternData, patternDataOf } from "../pattern"
import styles from "./PatternPicker.module.css"

// 見本の大きさ（ボタンの中と、一覧の中）
const BUTTON_SAMPLE = { w: 16, h: 16 }
const LIST_SAMPLE = { w: 60, h: 44 }
// 見本は、模様を小さめ（密の倍率）に描く
const SAMPLE_SCALE = DENSITY_SCALE.dense

function Sample({ data, size }: { data: PatternData; size: { w: number; h: number } }) {
  return (
    <span className={styles.sample}>
      <PatternSvg data={data} size={size} color="currentColor" corner="bottom-right" scale={SAMPLE_SCALE} />
    </span>
  )
}

export function PatternPicker({
  catalog,
  pattern,
  disabled,
  onPick,
}: {
  catalog: CoreCatalog
  pattern: string | undefined // 値の id（無ければ点）
  disabled: boolean
  onPick: (id: string) => void
}) {
  const t = useMessages(kit)
  const titleOf = useT()
  const [at, setAt] = useState<BubbleAt | undefined>()
  const button = useRef<HTMLButtonElement>(null)
  const id = pattern ?? PATTERN_DOTS.id
  const values = enumValuesOf(catalog, PATTERN.id).flatMap(v => {
    const data = patternDataOf(catalog, v.id)
    return data === undefined ? [] : [{ id: v.id, title: titleOf(v.title), data }]
  })
  const now = values.find(v => v.id === id)
  const close = () => setAt(undefined)
  return (
    <>
      <button
        ref={button}
        type="button"
        className={styles.opener}
        aria-label={t("Pattern")}
        title={t("Pattern")}
        aria-haspopup="menu"
        aria-expanded={at !== undefined}
        disabled={disabled}
        onClick={() => setAt(a => (a !== undefined || !button.current ? undefined : belowOf(button.current)))}
      >
        {now ? (
          <>
            <Sample data={now.data} size={BUTTON_SAMPLE} />
            {now.title}
          </>
        ) : (
          t("Unknown pattern {id}", { id })
        )}
        <span aria-hidden="true">▾</span>
      </button>
      {at && (
        <Bubble at={at} onClose={close} role="menu">
          <div className={styles.list}>
            {values.map(v => (
              <button
                key={v.id}
                type="button"
                role="menuitemradio"
                aria-checked={v.id === id}
                className={styles.choice}
                onClick={() => {
                  close()
                  onPick(v.id)
                }}
              >
                <Sample data={v.data} size={LIST_SAMPLE} />
                {v.title}
              </button>
            ))}
          </div>
        </Bubble>
      )}
    </>
  )
}
