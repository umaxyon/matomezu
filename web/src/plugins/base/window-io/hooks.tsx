// 画面がブラウザの窓に頼む物（ホストクライアントがインスタンスに渡した口）を、見た目から使うフック

import { useEffect, useState, useSyncExternalStore } from "react"
import type { PaneSending } from "../../../store/options"
import { useMessages } from "../../../ui/i18n"
import { useInstance } from "../../../ui/store-context"
import { kit } from "../kit"

// ブラウザのクリップボードに文字を書く関数。書けなければ投げる
export function useCopyText(): (text: string) => Promise<void> {
  return useInstance().copyText
}

// 文字をファイルにしてブラウザのダウンロードで落とす関数（name はファイル名）。落とせなければ投げる
export function useDownloadText(): (name: string, text: string) => void {
  return useInstance().downloadText
}

// url をブラウザの新しいタブで開く関数（開いたタブからこの窓は辿れない）。押した処理の中で呼ぶ（あとで呼ぶと、ブラウザが止める）
export function useOpenInNewTab(): (url: string) => void {
  return useInstance().openInNewTab
}

// ページの字（Noto Sans JP・KR・SC・TC）の @font-face のファイルの URL（画面の外の文書に、同じ字を読ませるときに使う）
export function useFontsCss(): string {
  return useInstance().fontsCss
}

// 字体 family（引用符の無い名前）のよく使う字を先に読ませる関数（page-font のウィジェットが使う。プラグイン API には出さない）
export function usePreloadFont(): (family: string) => void {
  const instance = useInstance()
  return instance.preloadFont
}

// 内蔵ブラウザの窓か（重い操作は行えないので、押せない見た目にして UsualBrowserOnly を添える）
export function useInPane(): boolean {
  return useInstance().inPane()
}

// 利用者が押せば送れるか（内蔵ブラウザの窓でなければ、いつも ready）
export function usePaneSending(): PaneSending {
  const instance = useInstance()
  return useSyncExternalStore(instance.watchPaneSending, instance.paneSending)
}

// 答えや郵便を送るボタンを押せるか。内蔵ブラウザの窓では、AI がツールを動かしている間と、もう送れない間は false
export function useCanSend(): boolean {
  return usePaneSending() === "ready"
}

// ふだんのブラウザで matomezu を開く関数。開けなければ投げる
export function useOpenUsualBrowser(): () => Promise<void> {
  return useInstance().openUsualBrowser
}

// 写した結果を見せる間（ミリ秒）
const COPIED_MS = 1500

const COPY_LABELS = { none: "Copy", done: "Copied", failed: "Could not copy" } as const

// ［コピー］のボタンの字を替える物: copy(text) でクリップボードに書き、copied は COPIED_MS の間だけ、書けたか（done）書けなかったか（failed）。ほかは none。label は copied に合うボタンの字
export function useCopied(): { copied: "none" | "done" | "failed"; copy: (text: string) => void; label: string } {
  const t = useMessages(kit)
  const copyText = useCopyText()
  const [copied, setCopied] = useState<"none" | "done" | "failed">("none")
  useEffect(() => {
    if (copied === "none") return
    const timer = setTimeout(() => setCopied("none"), COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied])
  const copy = (text: string) =>
    void copyText(text).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    )
  return { copied, copy, label: t(COPY_LABELS[copied]) }
}

// 利用者が端末で打つ matomezu の名前（Windows で npm から入れたなら matomezu.cmd。matomezu.ps1 は PowerShell の既定で止まる）
export function useMatomezuCommand(): string {
  return useInstance().command
}

// 描いている間、窓のタイトル（ブラウザのタブとタイトルバーに出る文字）を title にする。描かなくなったら、替える前のタイトルに戻す
export function useWindowTitle(title: string): void {
  const instance = useInstance()
  useEffect(() => {
    const before = instance.windowTitle()
    instance.setWindowTitle(title)
    return () => instance.setWindowTitle(before)
  }, [instance, title])
}
