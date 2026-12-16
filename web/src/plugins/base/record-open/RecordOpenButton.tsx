// レコードを開くボタン: 押すと、レコード to をその種類の開き方で開く（開き方を選ばせるなら、押した所の下に吹き出しで出す）。
// その種類の開き方が置かれていない・開き方のフックが投げたら、fallback を描く（書かなければ、押せない中身だけ）。
// label を書けば、ボタンの名前と乗せたときの札にする（中身が絵だけのとき）
import type { ReactNode } from "react"
import { PluginViewBoundary } from "../../../ui/plugin-view-boundary"
import { openerOrigin, type RecordOpener, type RecordRef, useRecordOpener } from "./hooks"
import { useOpening } from "./useOpening"

export function RecordOpenButton({
  to,
  className,
  label,
  fallback,
  children,
}: {
  to: RecordRef
  className?: string
  label?: string
  fallback?: ReactNode
  children: ReactNode
}) {
  const opener = useRecordOpener(to.kind)
  const still = fallback === undefined ? <span className={className}>{children}</span> : fallback
  if (!opener) return still
  return (
    <PluginViewBoundary origin={openerOrigin(to.kind)} fallback={still}>
      <OpenButton opener={opener} to={to} className={className} label={label}>
        {children}
      </OpenButton>
    </PluginViewBoundary>
  )
}

function OpenButton({
  opener,
  to,
  className,
  label,
  children,
}: {
  opener: RecordOpener
  to: RecordRef
  className: string | undefined
  label: string | undefined
  children: ReactNode
}) {
  const open = opener.useOpen()
  const { onClick, bubble } = useOpening(() => open(to))
  return (
    <>
      <button type="button" className={className} title={label} aria-label={label} onClick={onClick}>
        {children}
      </button>
      {bubble}
    </>
  )
}
