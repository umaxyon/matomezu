// プラグインが配る静止画 1 枚: 配布元 plugin の files/ の file を、中身を確かめて読んで描く。読み終えるまで印刷を待たせ、読めなければ missing を描く
import { type CSSProperties, type ReactNode, useEffect, useState } from "react"
import { usePrintHold } from "../print-preview/print-hold"
import { useReadPluginImage } from "./hooks"

interface PluginImageProps {
  plugin: string
  file: string
  missing: ReactNode
  className?: string
  style?: CSSProperties
}

export function PluginImage(props: PluginImageProps) {
  return <Loaded key={JSON.stringify([props.plugin, props.file])} {...props} />
}

function Loaded({ plugin, file, missing, className, style }: PluginImageProps) {
  const read = useReadPluginImage()
  const [src, setSrc] = useState<string>()
  const [failed, setFailed] = useState(false)
  const [loaded, setLoaded] = useState(false)
  usePrintHold(failed || loaded)
  useEffect(() => {
    let active = true
    let url: string | undefined
    read(plugin, file)
      .then(blob => {
        if (!active) return
        if (!blob) return setFailed(true)
        url = URL.createObjectURL(blob)
        setSrc(url)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [read, plugin, file])
  if (failed) return missing
  return (
    src && (
      <img
        src={src}
        alt=""
        draggable={false}
        className={className}
        style={style}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    )
  )
}
