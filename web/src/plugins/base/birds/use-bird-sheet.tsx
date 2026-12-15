// 鳥の絵のシート（paint.tsx が色を塗ったもの）を受け取るフック。絵の URL は、鳥の種類を足したプラグインが配るファイルから作る（base の usePluginFileUrl）
import { useEffect, useState } from "react"
import { useCatalog } from "../../../ui/store-context"
import { usePluginFileUrl } from "../assets/hooks"
import { type BirdKind, type BirdPictures, birdColors, birdKindOf, birdPicturesOf, TSUNAGIDORI_KIND } from "./kinds"
import { birdFace, birdSheet, type FaceEyes, faceKey, type Painted, paintedSheet, sheetKey } from "./paint"

// 鳥の種類 kind の絵の組の URL
function usePictures(kind: BirdKind): BirdPictures {
  return birdPicturesOf(kind, usePluginFileUrl())
}

// key の塗った絵（塗り終わるまでは null）
function usePainted(key: string, paint: () => Promise<Painted>): Painted | null {
  const [done, setDone] = useState<{ key: string; painted: Painted } | null>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: key が塗る物を表す
  useEffect(() => {
    let alive = true
    // 代わりの絵まで塗れなければ、出さないまま
    paint().then(
      painted => {
        if (alive) setDone({ key, painted })
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [key])
  return paintedSheet(key) ?? (done?.key === key ? done.painted : null)
}

// 塗った歩く絵のシート: URL と、描いた鳥の種類（絵が読めず代わりの絵を塗ったなら、つなぎどり。体の幅と歩き方はこの種類の物）
export interface BirdSheet {
  url: string
  kind: BirdKind
}

// 鳥 bird（鳥の種類の値 id。機能台帳に無ければつなぎどり）に配色 palette（配色の値の id。無いか機能台帳に無ければ元の配色）を塗ったシート。塗り終わるまでは null
export function useBirdSheet(bird: string, palette?: string): BirdSheet | null {
  const catalog = useCatalog().core
  const kind = birdKindOf(catalog, bird)
  const colors = birdColors(catalog, bird, palette)
  const pictures = usePictures(kind)
  const painted = usePainted(sheetKey(kind.id, colors), () => birdSheet(kind.id, pictures, colors))
  return painted && { url: painted.url, kind: painted.fallback ? TSUNAGIDORI_KIND : kind }
}

// 鳥 bird の顔の丸い絵（配色 palette を塗ったもの。ポインタなど）の URL。塗り終わるまでは null
export function useBirdFace(bird: string, palette?: string, eyes: FaceEyes = "open"): string | null {
  const catalog = useCatalog().core
  const kind = birdKindOf(catalog, bird)
  const colors = birdColors(catalog, bird, palette)
  const pictures = usePictures(kind)
  return usePainted(faceKey(kind.id, colors, eyes), () => birdFace(kind.id, pictures, colors, eyes))?.url ?? null
}
