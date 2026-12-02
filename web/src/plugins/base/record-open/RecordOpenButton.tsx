// レコードを開くボタン: 押すと、レコード to をその種類の開き方で開く（開き方を選ばせるなら、押した所の下に吹き出しで出す）。
// その種類の開き方が置かれていない・開き方のフックが投げたら、fallback を描く（書かなければ、押せない中身だけ）
import { type ReactNode, useCallback, useState } from "react"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { belowOf, type Choice, ChoiceBubble } from "../utils/ChoiceBubble"
import { openerOrigin, type RecordOpener, type RecordRef, useRecordOpener } from "./hooks"

export function RecordOpenButton({
  to,
  className,
  fallback,
  children,
}: {
  to: RecordRef
  className?: string
  fallback?: ReactNode
  children: ReactNode
}) {
  const opener = useRecordOpener(to.kind)
  const still = fallback === undefined ? <span className={className}>{children}</span> : fallback
  if (!opener) return still
  return (
    <PluginViewBoundary origin={openerOrigin(to.kind)} fallback={still}>
      <OpenButton opener={opener} to={to} className={className}>
        {children}
      </OpenButton>
    </PluginViewBoundary>
  )
}

function OpenButton({
  opener,
  to,
  className,
  children,
}: {
  opener: RecordOpener
  to: RecordRef
  className: string | undefined
  children: ReactNode
}) {
  const open = opener.useOpen()
  const [asked, setAsked] = useState<{ choices: readonly Choice[]; at: { x: number; y: number } } | null>(null)
  const close = useCallback(() => setAsked(null), [])
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={e => {
          const opened = open(to)
          if (opened === "opened") return
          setAsked({ choices: opened, at: e.detail === 0 ? belowOf(e.currentTarget) : { x: e.clientX, y: e.clientY } })
        }}
      >
        {children}
      </button>
      {asked ? <ChoiceBubble at={asked.at} choices={asked.choices} onClose={close} /> : null}
    </>
  )
}
