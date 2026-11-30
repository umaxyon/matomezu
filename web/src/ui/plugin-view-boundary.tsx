// プラグインの描く物が描くときに投げた例外を受け止め、その所だけを止める（ほかの画面と操作は動くまま）。
// 受け止めた例外は warning にせず（一度きりの出来事）、どのプラグインのどの物かを添えてログに出す。止めた所は、画面を読み直すまで描き直さない
import {
  Component,
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useSyncExternalStore,
} from "react"
import { splitId } from "../core/names"
import styles from "./plugin-view-boundary.module.css"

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
  | "binderTypeIcon"
  | "systemFolderIcon"
  | "enumValueIcon"
  | "contextMenuRows"
  | `${string}:${string}` // プラグインが決めた拡張ポイントの名前（ほかのプラグインの描く物を、使う側が包む）

// 止めた物: 出したプラグイン（差し替えたなら差し替えたプラグイン）・種類・id
export interface ViewOrigin {
  plugin: string
  kind: ViewKind
  id: string
}

// ログの行の頭（テストが受け止めた例外を見つける目印）
export const STOPPED_VIEW_LOG = "matomezu: a plugin's view stopped"

type Log = (text: string, ...more: unknown[]) => void
const toConsole: Log = (text, ...more) => console.error(text, ...more)

// 止めた所の記録を残す所（インスタンスの log）と、印の 2 行（今の言語の文）。MatomezuProvider が置く（ここから store-context を読むと、plugin.ts と輪になる）
export interface StoppedViews {
  log: Log
  mark(plugin: string): { title: string; line: string }
  plugins: StoppedPlugins
}
export const StoppedViewsContext = createContext<StoppedViews | null>(null)

// この窓で、描く所が止まったプラグイン（窓ごとに覚え、読み直すと消える。設定のプラグインの行が警告を出す）
export interface StoppedPlugins {
  add(plugin: string): void
  subscribe(listener: () => void): () => void
  get(): ReadonlySet<string>
}
export function createStoppedPlugins(): StoppedPlugins {
  let plugins: ReadonlySet<string> = new Set()
  const listeners = new Set<() => void>()
  return {
    add: plugin => {
      if (plugins.has(plugin)) return
      plugins = new Set([...plugins, plugin])
      for (const l of listeners) l()
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    get: () => plugins,
  }
}
const NO_PLUGINS: ReadonlySet<string> = new Set()
const NO_STOPPED_PLUGINS: StoppedPlugins = { add: () => {}, subscribe: () => () => {}, get: () => NO_PLUGINS }

// この窓で、描く所が止まったプラグイン（止まると描き直す）
export function useStoppedPlugins(): ReadonlySet<string> {
  const plugins = useContext(StoppedViewsContext)?.plugins ?? NO_STOPPED_PLUGINS
  return useSyncExternalStore(plugins.subscribe, plugins.get)
}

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
      onStop={plugin => views?.plugins.add(plugin)}
      subject={useContext(StoppedViewSubject)}
    >
      {children}
    </Boundary>
  )
}

type BoundaryState = { stopped: boolean; subject: unknown }
class Boundary extends Component<
  BoundaryProps & { log: Log; onStop: (plugin: string) => void; subject: unknown },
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
    this.props.onStop(this.props.origin.plugin)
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

// 止めた所の印（画面の部品の所に出す。図の中の形と線には出さない）: 止めた所の真ん中に、止めた事と、どのプラグインかの 2 行（インスタンスの外では何も出さない）
export function StoppedMark({ plugin }: { plugin: string }) {
  const mark = useContext(StoppedViewsContext)?.mark(plugin)
  if (!mark) return null
  return (
    <div className={styles.stopped}>
      <span className={styles.title}>{mark.title}</span>
      <span>{mark.line}</span>
    </div>
  )
}

// 画面の部品（ウィジェット・プレゼンテーション・設定の項目）のコンポーネント View を、止めたらその所に印を出すコンポーネントに包む
export function guardMarked<P extends object>(origin: ViewOrigin, View: ComponentType<P>): (props: P) => ReactNode {
  return guardView(origin, View, () => <StoppedMark plugin={origin.plugin} />)
}
