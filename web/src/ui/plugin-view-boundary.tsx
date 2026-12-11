// プラグインの描く物が描くときに投げた例外を受け止め、その所だけを止める（ほかの画面と操作は動くまま）。
// 受け止めた例外は warning にせず（一度きりの出来事）、どのプラグインのどの物かを添えてログに出す。止めた所は、描く物（StoppedViewSubject）が変わるか、画面を読み直すまで描き直さない
import { Component, type ComponentType, createContext, type ReactNode, useContext, useEffect } from "react"
import { splitId } from "../core/names"

// 止めた物の種類（記録の行に出す）
export type ViewKind =
  | "presentation"
  | "item"
  | "itemIcon"
  | "connector"
  | "connectorOverlay"
  | "setting"
  | "userSetting"
  | "dialog"
  | "tool"
  | "widget"
  | "commandIcon"
  | "pageTypeIcon"
  | "pageSettingsPane"
  | "newPagePane"
  | "binderTypeIcon"
  | "systemFolderIcon"
  | "enumValueIcon"
  | "contextMenuRows"
  | `${string}:${string}` // 包んだプラグインが付けた、止めた物の種類の名前（kit.name。ほかのプラグインの描く物を、使う側が包む）

// 止めた物: 出したプラグイン（差し替えたなら差し替えたプラグイン。いくつものプラグインの物を合わせて描くなら、空白で区切った並び）・種類・id
export interface ViewOrigin {
  plugin: string
  kind: ViewKind
  id: string
}

// ログの行の頭（テストが受け止めた例外を見つける目印）
export const STOPPED_VIEW_LOG = "matomezu: a plugin's view stopped"

type Log = (text: string, ...more: unknown[]) => void
const toConsole: Log = (text, ...more) => console.error(text, ...more)

// 止めた所の記録を残す所（インスタンスの log）と、止めた所の印（スロット stopped に置いたウィジェットのビュー）。MatomezuProvider が置く（ここから store-context を読むと、plugin.ts と輪になる）
export interface StoppedViews {
  log: Log
  marks: readonly ((props: { plugin: string }) => ReactNode)[]
  stop(plugins: readonly string[]): void // 描く所が止まったプラグインを、窓の状態に覚える
}
export const StoppedViewsContext = createContext<StoppedViews | null>(null)

// 描く物（開いたページなど）。変わると、止めた所をもう一度描いてみる（同じビューが別の物を描くとき、前の物で止めたままにしない）
export const StoppedViewSubject = createContext<unknown>(undefined)

function logStoppedView(log: Log, origin: ViewOrigin, error: unknown) {
  log(`${STOPPED_VIEW_LOG}: ${origin.plugin} ${origin.kind} ${origin.id}`, error)
}

interface BoundaryProps {
  origin: ViewOrigin
  fallback: ReactNode // 止めたときに描く物
  children: ReactNode
}

// children が描くときに投げたら、fallback（書かなければ、その所に止めた印）を描く。記録はインスタンスの log に残す（インスタンスの外ではコンソール）。
// ほかのプラグインの描く物（拡張ポイントの中身）を描く所は、使う側がこれで包む（origin の plugin はその物を出したプラグイン。書かなければ id の持ち主）
export function PluginViewBoundary({
  origin: given,
  fallback,
  children,
}: {
  origin: Omit<ViewOrigin, "plugin"> & { plugin?: string }
  fallback?: ReactNode
  children: ReactNode
}) {
  const origin = { ...given, plugin: given.plugin ?? splitId(given.id).owner ?? given.id }
  const views = useContext(StoppedViewsContext)
  return (
    <Boundary
      origin={origin}
      fallback={fallback === undefined ? <StoppedMark plugin={origin.plugin} /> : fallback}
      log={views?.log ?? toConsole}
      onStop={plugins => views?.stop(plugins)}
      subject={useContext(StoppedViewSubject)}
    >
      {children}
    </Boundary>
  )
}

type BoundaryState = { stopped: boolean; subject: unknown }
class Boundary extends Component<
  BoundaryProps & { log: Log; onStop: (plugins: readonly string[]) => void; subject: unknown },
  BoundaryState
> {
  override state: BoundaryState = { stopped: false, subject: this.props.subject }
  static getDerivedStateFromProps(props: { subject: unknown }, state: BoundaryState): Partial<BoundaryState> | null {
    return props.subject === state.subject ? null : { stopped: false, subject: props.subject }
  }
  static getDerivedStateFromError(): Partial<BoundaryState> {
    return { stopped: true }
  }
  override componentDidCatch(error: unknown) {
    logStoppedView(this.props.log, this.props.origin, error)
    this.props.onStop(this.props.origin.plugin.split(" "))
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

// 止めたときに何も描かず、run を呼ぶ（止めたダイアログを閉じる: 枠と Esc はビューの側にあるので、残すと見えないダイアログがキーと編集のロックを持ち続ける。
// 止めた測るだけのビューのページを、測らないページにする）
export function OnStopped({ run }: { run: () => void }) {
  useEffect(() => run(), [run])
  return null
}

// 止めた所の印の中か（印が投げたら、印の印は出さない）
const InsideMark = createContext(false)

// 止めた所の印（画面の部品の所に出す。図の中の形と線には出さない）: スロット stopped に置いたウィジェットに、止めた物を出したプラグインを渡して描く
// （インスタンスの外と、印の中では何も出さない）
function StoppedMark({ plugin }: { plugin: string }) {
  const marks = useContext(StoppedViewsContext)?.marks
  const inside = useContext(InsideMark)
  if (!marks || inside) return null
  return (
    <InsideMark.Provider value={true}>
      {marks.map((Mark, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: 印はスロットに置いた順に並び、並びは変わらない
        <Mark key={i} plugin={plugin} />
      ))}
    </InsideMark.Provider>
  )
}

// 画面の部品（ウィジェット・プレゼンテーション・設定の項目）のコンポーネント View を、止めたらその所に印を出すコンポーネントに包む
export function guardMarked<P extends object>(origin: ViewOrigin, View: ComponentType<P>): (props: P) => ReactNode {
  return guardView(origin, View, () => <StoppedMark plugin={origin.plugin} />)
}
