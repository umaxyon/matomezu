// チケットプレフィクスとストーリープレフィクスの 2 つの入力（プロジェクト設定・プロジェクトのインポート・プロジェクトを作る入力）。
// 空・ほかのプロジェクトとの重なり（prefixOverlaps）は、名前の行の右に赤い字で出し、入力を赤くする。
// storyShown が false ならストーリープレフィクスの入力を出さない。hint はチケットプレフィクスの入力の右に添える文
import { useMessages } from "../../../plugin-api/ui"
import { controlClass, Field, TextField } from "../../base/ui"
import { kit } from "../kit"
import { PREFIX_PATTERN, prefixOverlaps, STORY_PREFIX_PATTERN } from "../project"
import styles from "./ProjectSettingsDialog.module.css"

// 打っている途中のプレフィクス（空も許す。決めるときは空を断る）
const PREFIX_TYPING = /^([A-Za-z]{1,3}-?)?$/
const STORY_PREFIX_TYPING = /^[A-Za-z]?$/

// 2 つのプレフィクスの、空か・ほかのプロジェクト others と重なるか・決めてよいか
export function prefixState(
  prefix: string,
  storyPrefix: string,
  others: readonly { prefix: string; storyPrefix: string }[],
) {
  const prefixMissing = prefix.trim() === ""
  const storyPrefixMissing = storyPrefix.trim() === ""
  const overlaps = prefixOverlaps(prefix, storyPrefix, others)
  const prefixTaken = !prefixMissing && overlaps.ticketTaken
  const storyPrefixTaken = !storyPrefixMissing && (overlaps.storyIsTicket || overlaps.storyTaken)
  return {
    prefixMissing,
    storyPrefixMissing,
    prefixTaken,
    storyPrefixTaken,
    ready:
      !prefixMissing &&
      PREFIX_PATTERN.test(prefix) &&
      !prefixTaken &&
      STORY_PREFIX_PATTERN.test(storyPrefix) &&
      !storyPrefixTaken,
  }
}

export function PrefixFields({
  prefix,
  storyPrefix,
  others,
  onPrefix,
  onStoryPrefix,
  storyShown = true,
  hint,
}: {
  prefix: string
  storyPrefix: string
  others: readonly { prefix: string; storyPrefix: string }[]
  onPrefix: (prefix: string) => void
  onStoryPrefix: (storyPrefix: string) => void
  storyShown?: boolean
  hint?: string
}) {
  const t = useMessages(kit)
  const s = prefixState(prefix, storyPrefix, others)
  return (
    <>
      <Field
        label={t("Ticket prefix")}
        help={{ text: t("Ticket prefix help"), label: t("About the ticket prefix") }}
        aside={
          s.prefixMissing ? (
            <Required text={t("Required")} />
          ) : s.prefixTaken ? (
            <Required text={t("Used by another project")} />
          ) : null
        }
      >
        {id => (
          <span className={styles.prefixRow}>
            <TextField
              id={id}
              className={`${controlClass} ${styles.prefixInput}`}
              aria-invalid={s.prefixMissing || s.prefixTaken}
              placeholder={t("Up to 3 letters and a hyphen")}
              value={prefix}
              onChange={e => PREFIX_TYPING.test(e.target.value) && onPrefix(e.target.value)}
            />
            {hint && <span className={styles.prefixHint}>{hint}</span>}
          </span>
        )}
      </Field>
      {storyShown && (
        <Field
          label={t("Story prefix")}
          aside={
            s.storyPrefixMissing ? (
              <Required text={t("Required")} />
            ) : s.storyPrefixTaken ? (
              <Required text={t("Used as a ticket prefix")} />
            ) : null
          }
        >
          {id => (
            <TextField
              id={id}
              className={`${controlClass} ${styles.prefixInput}`}
              aria-invalid={s.storyPrefixMissing || s.storyPrefixTaken}
              placeholder={t("One letter")}
              value={storyPrefix}
              onChange={e => STORY_PREFIX_TYPING.test(e.target.value) && onStoryPrefix(e.target.value)}
            />
          )}
        </Field>
      )}
    </>
  )
}

// 名前の行の右の、赤い字の 1 語（必須・重なり）
export function Required({ text }: { text: string }) {
  return <span className={styles.required}>{text}</span>
}
