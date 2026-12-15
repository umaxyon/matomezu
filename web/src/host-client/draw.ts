// 裏窓: AI に頼まれてページを描くために、常駐が見えない形で起こしたブラウザの窓（URL の draw に描く物の id）。
// 常駐から描く物を読み、描き終えるまで常駐が答えない画像（hold）を読み込みに入れて、ブラウザが撮るのを待たせる。
// 描き終えたら、フォントを読み終え、描いた物が画面に出てから、描いた矩形を常駐に知らせる（常駐が hold に答え、ブラウザが撮る）
import { z } from "zod"
import { fail } from "../core/errors"
import type { DrawRequest, DrawResult } from "../store/options"

const SpecSchema = z.object({
  page: z.string(),
  area: z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() }).optional(),
  scale: z.number(),
  width: z.number(),
  height: z.number(),
  lang: z.string().optional(),
})

// 裏窓なら、描く物の id（そうでなければ undefined）
export function drawShot(): string | undefined {
  return new URLSearchParams(location.search).get("draw") ?? undefined
}

// 描く物を読み、撮るのを待たせる。lang は、常駐が知らせた利用者の窓の言語（知らなければ無し）。描く物を読めなければ E432
export async function drawRequestOf(shot: string): Promise<{ request: DrawRequest; lang?: string }> {
  const base = `api/draw/${encodeURIComponent(shot)}`
  const hold = document.createElement("img")
  hold.src = `${base}/hold`
  hold.alt = ""
  hold.style.display = "none"
  document.body.append(hold)
  document.body.style.margin = "0"
  const res = await fetch(base)
  if (!res.ok) fail("E432", { status: `${res.status}` })
  const spec = SpecSchema.parse(await res.json())
  const request: DrawRequest = {
    page: spec.page,
    ...(spec.area ? { area: spec.area } : {}),
    scale: spec.scale,
    width: spec.width,
    height: spec.height,
    done: result => void tell(base, result),
  }
  return spec.lang ? { request, lang: spec.lang } : { request }
}

async function tell(base: string, result: DrawResult) {
  await document.fonts.ready
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
  await fetch(`${base}/drawn`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(result),
  })
}
