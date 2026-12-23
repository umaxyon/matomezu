// ツールの使用 1 回の中身（何の操作か・名前・何のための使用か・中身の全部）。許可の問いのダイアログと、自動の判定の断りのダイアログが描く
import type { PermissionCall } from "../../../store/host-state"
import { useMessages } from "../../../ui/i18n"
import { kit } from "../kit"
import { EmojiText } from "../text/EmojiText"
import styles from "./PermissionCallView.module.css"

const KIND_TITLES = {
  command: "Run a command",
  edit: "Edit a file",
  tool: "Use a tool",
} as const satisfies Record<PermissionCall["kind"], string>

export function PermissionCallView({ call }: { call: PermissionCall }) {
  const t = useMessages(kit)
  return (
    <>
      <p className={styles.kind}>{t(KIND_TITLES[call.kind])}</p>
      {call.name ? (
        <p className={styles.about}>
          <EmojiText text={call.name} />
        </p>
      ) : null}
      {call.reason ? (
        <p className={styles.about}>
          <EmojiText text={call.reason} />
        </p>
      ) : null}
      <pre className={styles.text}>{call.kind === "edit" ? <Changes text={call.text} /> : call.text}</pre>
      {call.extra ? <pre className={styles.extra}>{call.extra}</pre> : null}
    </>
  )
}

// 編集の変わる所: 消える行（-）と足す行（+）の地に色を付ける
function Changes({ text }: { text: string }) {
  return text.split("\n").map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 行は並べ替わらない
    <span key={i} className={styles.line} data-mark={line[0] === "-" ? "removed" : line[0] === "+" ? "added" : "same"}>
      {`${line}\n`}
    </span>
  ))
}
