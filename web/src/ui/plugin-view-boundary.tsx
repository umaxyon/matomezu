// プラグインの描く物が描くときに投げた例外を受け止め、その所だけを止める（ほかの画面と操作は動くまま）。
// 受け止めた例外は warning にせず（一度きりの出来事）、どのプラグインのどの物かを添えてログに出す。止めた所は、画面を読み直すまで描き直さない
import { Component, type ComponentType, type ErrorInfo, type ReactNode, useEffect } from "react"

// 止めた物: 出したプラグイン（差し替えたなら差し替えたプラグイン）・種類・id
export interface ViewOrigin {
  plugin: string
  kind: string
  id: string
}

// ログの行の頭（テストが受け止めた例外を見つける目印）
export const STOPPED_VIEW_LOG = "matomezu: a plugin's view stopped"

export function logStoppedView(origin: ViewOrigin, error: unknown, componentStack?: string | null) {
  console.error(`${STOPPED_VIEW_LOG}: ${origin.plugin} ${origin.kind} ${origin.id}`, error, componentStack ?? "")
}

interface BoundaryProps {
  origin: ViewOrigin
  fallback: ReactNode // 止めたときに描く物
  children: ReactNode
}

export class PluginViewBoundary extends Component<BoundaryProps, { stopped: boolean }> {
  override state = { stopped: false }
  static getDerivedStateFromError() {
    return { stopped: true }
  }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    logStoppedView(this.props.origin, error, info.componentStack)
  }
  override render() {
    return this.state.stopped ? this.props.fallback : this.props.children
  }
}

// コンポーネント View を、止めたら fallback（受け取った props から決める。無ければ何も描かない）を描くコンポーネントに包む
export function guardView<P extends object>(
  origin: ViewOrigin,
  View: ComponentType<P>,
  fallback: (props: P) => ReactNode = () => null,
): (props: P) => ReactNode {
  const Guarded = (props: P) => (
    <PluginViewBoundary origin={origin} fallback={fallback(props)}>
      <View {...props} />
    </PluginViewBoundary>
  )
  Guarded.displayName = `Guarded(${origin.id})`
  return Guarded
}

// 絵（ReactNode）を、止めたら何も描かない絵に包む（無い絵はそのまま）
export function guardNode(origin: ViewOrigin, node: ReactNode): ReactNode {
  if (node === undefined || node === null || typeof node === "boolean") return node
  return (
    <PluginViewBoundary origin={origin} fallback={null}>
      {node}
    </PluginViewBoundary>
  )
}

// 止めたダイアログは開いたままにせず、すぐ閉じる（枠と Esc はビューの側にあるので、残すと見えないダイアログがキーと編集のロックを持ち続ける）
export function CloseStopped({ onClose }: { onClose: () => void }) {
  useEffect(() => onClose(), [onClose])
  return null
}
