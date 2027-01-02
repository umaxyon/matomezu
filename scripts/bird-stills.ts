// 鳥の素材（birds.ts と同じ、色を変えられるマスク付きのスプライト）の、正面・左・右を見るコマをなぞり、止まった絵（大きくしてもぼけない線と面）を書き出す。
// 使い方: bun scripts/bird-stills.ts <素材のフォルダ>（<鳥>-neutral.png・-feather.png・-inner.png・-flag.png がある所）
// 書き出す先は、鳥の種類ごとの絵の組のフォルダの still.json（形は web/src/plugins/base/birds/still.ts の StillSchema）。
// なぞり方: 画素を面（外羽・内羽・旗と、決まった色を近い色にまとめた面）に分け、面の境目の混ざった色を隣の面に寄せ、面ごとの等値線を曲線にする。
// 外羽・内羽・旗の面は、明るさを数段に分けて重ねる（色は描くときに配色から決まる）。目は、境目が色で分かれない鳥があるので、位置と大きさ（EYES）で描く
import { writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { BIRD_PALETTE_VALUES } from "../web/src/plugins/base/birds/colors"
import { BIRD_KIND_VALUES, BIRD_PICTURE_FILES } from "../web/src/plugins/base/birds/kinds"
import { parseHex, type Rgb, tinted } from "../web/src/plugins/base/birds/recolor"
import { FACING_FRAMES, SOURCE } from "../web/src/plugins/base/birds/sheets"
import type { Still, StillFace } from "../web/src/plugins/base/birds/still"
import { FACINGS, type Facing } from "../web/src/plugins/base/utils/facing"
import { decode, type Raster } from "./png-read"

const N = SOURCE.cell // 1 コマの一辺
const M = N * N
const PARTS = ["feather", "inner", "flag"] as const

type Ring = [number, number][]
// 目 1 つ: 瞳の中心 x・y、半径 x・y、傾き（度）、光の中心 x・y、半径 x・y（コマの px）
type Eye = [number, number, number, number, number, number, number, number, number]
const EYES: Record<string, Record<Facing, Eye[]>> = {
  tsunagidori: {
    left: [[189.8, 272.2, 15.7, 15.9, 0, 184.2, 265.8, 4.2, 4.2]],
    front: [
      [165.1, 261.8, 12.7, 14.9, 0, 169.0, 255.7, 4.0, 4.0],
      [239.2, 260.5, 12.5, 14.6, 0, 242.9, 254.1, 3.7, 3.7],
    ],
    right: [[238.6, 265.3, 14.6, 15.1, 0, 243.7, 258.9, 4.5, 4.5]],
  },
  inko: {
    left: [[190.8, 246.4, 14.6, 14.3, 0, 188.2, 241.7, 4.2, 4.2]],
    front: [
      [195.9, 249.6, 13.0, 14.1, 0, 197.5, 244.6, 4.0, 4.0],
      [251.1, 246.4, 12.7, 13.8, 0, 248.5, 241.7, 4.0, 4.0],
    ],
    right: [[238.9, 244.3, 14.3, 14.6, 0, 241.0, 239.3, 4.2, 4.2]],
  },
  buncho: {
    left: [[191.4, 244.6, 14.6, 14.3, 0, 186.6, 238.7, 4.2, 4.2]],
    front: [
      [188.7, 247.2, 11.2, 12.5, 0, 189.8, 241.9, 3.7, 3.7],
      [256.4, 246.4, 11.2, 12.5, 0, 254.8, 241.1, 3.7, 3.7],
    ],
    right: [[228.3, 239.3, 15.4, 14.9, 0, 232.8, 233.2, 4.5, 4.5]],
  },
  suzume: {
    left: [
      [192.9, 259.4, 18.1, 18.6, 0, 189.0, 250.9, 4.8, 4.8],
      [145.1, 245.6, 7.4, 14.9, 15, 146.7, 240.6, 2.7, 4.5],
    ],
    front: [
      [173.0, 259.2, 17.3, 18.3, 0, 177.5, 250.9, 4.8, 4.8],
      [244.2, 259.4, 17.3, 18.3, 0, 239.7, 250.9, 4.8, 4.8],
    ],
    right: [
      [226.1, 260.0, 18.6, 19.1, 0, 230.1, 250.7, 5.0, 5.0],
      [273.4, 243.5, 7.4, 15.1, -20, 270.2, 238.2, 2.4, 4.2],
    ],
  },
  fukurou: {
    left: [
      [200.7, 272.2, 15.1, 16.5, 0, 194.5, 266.1, 3.7, 3.7],
      [147.0, 258.4, 9.3, 15.1, 5, 143.5, 252.8, 2.9, 3.5],
    ],
    front: [
      [186.3, 262.6, 15.1, 16.5, 0, 192.2, 257.3, 4.0, 4.0],
      [250.1, 262.6, 15.4, 16.5, 0, 243.9, 257.3, 4.0, 4.0],
    ],
    right: [
      [211.8, 270.3, 15.1, 16.5, 0, 218.4, 264.5, 4.0, 4.0],
      [271.6, 258.7, 9.0, 15.1, -5, 275.0, 253.3, 2.7, 3.5],
    ],
  },
}

const BEAK = { red: 150, gap: 80 } // くちばしの画素（赤みが強い）。目に重なる所は目にしない
const RING = 1.14 // 目の縁の、色の混ざった画素の幅（目の半径との比）
const CLUSTERS = 20 // 決まった色をまとめる数（近い色どうしは、あとで 1 つにする）
const ALIKE = 700 // 1 つにする色の近さ（差の 2 乗の和）
const DARK = { sum: 330, alike: 5000 } // 暗い色（ふちの線。R・G・B の和が sum より小さい）どうしは、もっと離れていても 1 つにする
const FIXED = 3 // 面の番号: 0〜2 は外羽・内羽・旗、ここから決まった色
const EYE = FIXED + CLUSTERS // ここから目（1 つの目に、瞳と光の 2 つ）
const GLINT: Rgb = [252, 251, 248]

const at = (a: ArrayLike<number>, i: number) => a[i] as number
const distance = (a: Rgb, b: Rgb) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
const isDark = (c: Rgb) => c[0] + c[1] + c[2] < DARK.sum
const hex = (c: Rgb) => `#${c.map(v => Math.round(Math.min(255, v)).toString(16).padStart(2, "0")).join("")}`

// 点が楕円の中か（中心が 0、縁が 1）
function within(x: number, y: number, [cx, cy, rx, ry]: readonly number[], degrees: number): number {
  const [sin, cos] = [Math.sin((degrees * Math.PI) / 180), Math.cos((degrees * Math.PI) / 180)]
  const [dx, dy] = [x - (cx as number), y - (cy as number)]
  return Math.hypot((dx * cos + dy * sin) / (rx as number), (dy * cos - dx * sin) / (ry as number))
}

// まわり r 画素の平均を 2 回とってならす
function blur(from: Float32Array, r: number): Float32Array {
  let now = from
  for (let pass = 0; pass < 2; pass++)
    for (const step of [1, N]) {
      const out = new Float32Array(M)
      for (let i = 0; i < M; i++) {
        const q = step === 1 ? i % N : Math.floor(i / N)
        let sum = 0
        for (let k = -r; k <= r; k++) sum += at(now, i + (Math.max(0, Math.min(N - 1, q + k)) - q) * step)
        out[i] = sum / (2 * r + 1)
      }
      now = out
    }
  return now
}
const shares = (r: number, value: (i: number) => number) =>
  blur(
    Float32Array.from({ length: M }, (_, i) => value(i)),
    r,
  )

// 値が level になる線を、閉じた折れ線にする（マーチングスクエア）。角の並びは左上・右上・右下・左下、辺は上・右・下・左
const EDGES: Record<number, [number, number][]> = {
  1: [[3, 0]],
  2: [[0, 1]],
  3: [[3, 1]],
  4: [[1, 2]],
  5: [
    [3, 0],
    [1, 2],
  ],
  6: [[0, 2]],
  7: [[3, 2]],
  8: [[2, 3]],
  9: [[2, 0]],
  10: [
    [0, 1],
    [2, 3],
  ],
  11: [[2, 1]],
  12: [[1, 3]],
  13: [[1, 0]],
  14: [[0, 3]],
}
function contours(field: Float32Array, level: number): Ring[] {
  const next = new Map<string, { to: string; x: number; y: number }>()
  const value = (x: number, y: number) => (x < 0 || y < 0 || x >= N || y >= N ? 0 : at(field, y * N + x))
  for (let y = -1; y < N; y++)
    for (let x = -1; x < N; x++) {
      const v = [value(x, y), value(x + 1, y), value(x + 1, y + 1), value(x, y + 1)]
      const edges = EDGES[v.reduce((sum, q, i) => sum | (q >= level ? 1 << i : 0), 0)]
      if (!edges) continue
      const part = (i: number, j: number) => (level - at(v, i)) / (at(v, j) - at(v, i))
      const point = (edge: number) => {
        if (edge === 0) return { key: `h${x},${y}`, x: x + part(0, 1), y }
        if (edge === 1) return { key: `v${x + 1},${y}`, x: x + 1, y: y + part(1, 2) }
        if (edge === 2) return { key: `h${x},${y + 1}`, x: x + part(3, 2), y: y + 1 }
        return { key: `v${x},${y}`, x, y: y + part(0, 3) }
      }
      for (const [a, b] of edges) {
        const from = point(a)
        next.set(from.key, { to: point(b).key, x: from.x, y: from.y })
      }
    }
  const rings: Ring[] = []
  for (const start of next.keys()) {
    const ring: Ring = []
    let key = start
    for (let p = next.get(key); p; p = next.get(key)) {
      ring.push([p.x, p.y])
      next.delete(key)
      key = p.to
    }
    rings.push(ring)
  }
  return rings
}

const areaOf = (ring: Ring) =>
  Math.abs(
    ring.reduce((sum, [x, y], i) => {
      const [nx, ny] = ring[(i + 1) % ring.length] as [number, number]
      return sum + x * ny - nx * y
    }, 0) / 2,
  )

// 折れ線の点を、ずれが error までに収まるように減らす
function simplify(line: Ring, error: number): Ring {
  const [a, b] = [line[0], line.at(-1)]
  if (!a || !b || line.length < 3) return line
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  let far = 0
  let most = 0
  line.forEach(([x, y], i) => {
    const d = length
      ? Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / length
      : Math.hypot(x - a[0], y - a[1])
    if (d > most) [most, far] = [d, i]
  })
  return most > error
    ? [...simplify(line.slice(0, far + 1), error).slice(0, -1), ...simplify(line.slice(far), error)]
    : [a, b]
}

// 閉じた折れ線を、角は残してほかは滑らかな曲線のパス（前の点からの差で書く）にする。面積が least より小さい物は捨てる
function pathOf(rings: Ring[], error: number, least: number): string {
  const tenth = (v: number) => Math.round(v * 10)
  const text = (values: number[]) =>
    values
      .map(v => String(v / 10))
      .join(" ")
      .replaceAll(" -", "-")
  return rings
    .filter(r => areaOf(r) > least)
    .map(ring => {
      const half = Math.floor(ring.length / 2)
      const points = [
        ...simplify(ring.slice(0, half + 1), error).slice(0, -1),
        ...simplify([...ring.slice(half), ring[0] as [number, number]], error).slice(0, -1),
      ]
      if (points.length < 3) return ""
      const p = (i: number) => points[(i + points.length) % points.length] as [number, number]
      // 点 i での線の向き（角なら無し）
      const heading = (i: number): [number, number] => {
        const [a, b, c] = [p(i - 1), p(i), p(i + 1)]
        const [u, w] = [
          [b[0] - a[0], b[1] - a[1]],
          [c[0] - b[0], c[1] - b[1]],
        ] as [[number, number], [number, number]]
        const cos = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1)
        const length = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1
        return cos < 0.35 ? [0, 0] : [(c[0] - a[0]) / length, (c[1] - a[1]) / length]
      }
      let now = p(0).map(tenth) as [number, number]
      let d = `M${text(now)}`
      for (let i = 0; i < points.length; i++) {
        const [a, b, from, to] = [p(i), p(i + 1), heading(i), heading(i + 1)]
        const third = Math.hypot(b[0] - a[0], b[1] - a[1]) / 3
        const curve = [a[0] + from[0] * third, a[1] + from[1] * third, b[0] - to[0] * third, b[1] - to[1] * third, ...b]
        const moved = curve.map((v, k) => tenth(v) - (now[k % 2] as number))
        d += `c${text(moved)}`
        now = b.map(tenth) as [number, number]
      }
      return `${d}z`
    })
    .join("")
}

// 1 コマをなぞる。colors は元の配色（境目の混ざった色を見分けるのに使う。書き出す絵には入らない）
function trace(neutral: Raster, masks: Raster[], frame: number, colors: Rgb[], eyes: Eye[]): Still {
  const origin = Math.floor(frame / 4) * N * neutral.w + (frame % 4) * N
  const source = (i: number) => (origin + Math.floor(i / N) * neutral.w + (i % N)) * 4
  const face = new Int8Array(M).fill(-1) // 画素の面の番号（-1 は絵の外）
  const shade = new Float32Array(M)
  const rgb: Rgb[] = Array.from({ length: M }, () => [0, 0, 0])
  const color = (i: number) => rgb[i] as Rgb
  for (let i = 0; i < M; i++) {
    const o = source(i)
    const alpha = at(neutral.data, o + 3)
    if (alpha < 77) continue
    shade[i] = at(neutral.data, o) / 128
    const weights = masks.map(m => at(m.data, o + 3))
    if (weights.reduce((a, b) => a + b, 0) < alpha / 2) {
      face[i] = FIXED
      rgb[i] = [at(neutral.data, o), at(neutral.data, o + 1), at(neutral.data, o + 2)]
    } else {
      const part = weights.indexOf(Math.max(...weights))
      face[i] = part
      rgb[i] = tinted(colors[part] as Rgb, at(shade, i))
    }
  }

  // 目: 瞳と光を楕円で決め、縁の混ざった画素に印を付ける
  const edge = new Uint8Array(M)
  const eyeColors: Rgb[] = []
  eyes.forEach((eye, e) => {
    const sum = [0, 0, 0]
    let count = 0
    const [turn, pupil, glint] = [eye[4], eye.slice(0, 4), eye.slice(5)]
    for (let i = 0; i < M; i++) {
      const [r, , b] = color(i)
      if (at(face, i) < 0 || (r > BEAK.red && r - b > BEAK.gap)) continue
      const near = within(i % N, Math.floor(i / N), pupil, turn)
      if (near > RING) continue
      if (near > 1) {
        edge[i] = 1
        continue
      }
      const light = within(i % N, Math.floor(i / N), glint, turn)
      face[i] = EYE + e * 2 + (light <= 1 ? 1 : 0)
      if (near < 0.85 && light > 1.5) {
        color(i).forEach((v, c) => {
          sum[c] = at(sum, c) + v
        })
        count++
      }
    }
    eyeColors.push(sum.map(v => v / count) as unknown as Rgb, GLINT)
  })
  for (let i = 0; i < M; i++) if (at(face, i) >= EYE) rgb[i] = eyeColors[at(face, i) - EYE] as Rgb

  // 決まった色の画素を、近い色にまとめる（初めの色は、互いに離れた物から選ぶ）
  const fixed = Array.from({ length: M }, (_, i) => i).filter(i => face[i] === FIXED)
  const few = fixed.filter((_, i) => i % 7 === 0)
  let means: Rgb[] = [color(fixed[fixed.length >> 1] as number)]
  const closest = (c: Rgb) =>
    means.reduce((best, m, j) => (distance(m, c) < distance(means[best] as Rgb, c) ? j : best), 0)
  while (means.length < CLUSTERS) {
    const gaps = few.map(i => distance(means[closest(color(i))] as Rgb, color(i)))
    means.push(color(few[gaps.indexOf(Math.max(...gaps))] as number))
  }
  const gather = () => {
    for (let turn = 0; turn < 14; turn++) {
      const sums = means.map(() => [0, 0, 0, 0])
      for (const i of fixed) {
        const c = closest(color(i))
        face[i] = FIXED + c
        const sum = sums[c] as number[]
        for (let k = 0; k < 3; k++) sum[k] = at(sum, k) + (color(i)[k] as number)
        sum[3] = at(sum, 3) + 1
      }
      means = sums.map((s, j) => (s[3] ? (s.slice(0, 3).map(v => v / at(s, 3)) as unknown as Rgb) : (means[j] as Rgb)))
    }
  }
  gather()
  // 近い色どうしを 1 つにしてまとめ直す（同じ線や面が 2 つに割れて、細切れにならないように）
  means = means.filter(
    (m, j) => means.findIndex(o => distance(m, o) < (isDark(m) && isDark(o) ? DARK.alike : ALIKE)) === j,
  )
  gather()

  // 面の芯（上下左右が同じ面）でない画素のうち、2 つの面の間の混ざった色を、色の近い面に入れる。どちらでもない色は細い線なので残す
  const core = Array.from({ length: M }, (_, i) => {
    if (at(face, i) < 0 || edge[i]) return false
    return at(face, i) >= EYE || [-1, 1, -N, N].every(d => at(face, i + d) < 0 || face[i + d] === face[i])
  })
  const settled = Int8Array.from(face)
  for (let i = 4 * N; i < M - 4 * N; i++) {
    if (at(face, i) < 0 || core[i]) continue
    const nearest = new Map<number, { far: number; color: Rgb }>()
    for (let dy = -3; dy <= 3; dy++)
      for (let dx = -3; dx <= 3; dx++) {
        const q = i + dy * N + dx
        const far = dx * dx + dy * dy
        if (core[q] && far < (nearest.get(at(face, q))?.far ?? Number.POSITIVE_INFINITY))
          nearest.set(at(face, q), { far, color: color(q) })
      }
    const own = color(i)
    const around = [...nearest]
      .map(([f, n]) => ({ face: f, color: n.color, gap: distance(own, n.color) }))
      .sort((a, b) => a.gap - b.gap)
    const first = around[0]
    if (!first) continue
    const mixed = around.some(a =>
      around.some(b => {
        const way = b.color.map((v, k) => v - (a.color[k] as number))
        const length = way.reduce((sum, v) => sum + v * v, 0)
        if (!length) return false
        const along = way.reduce((sum, v, k) => sum + v * ((own[k] as number) - (a.color[k] as number)), 0) / length
        const t = Math.max(0, Math.min(1, along))
        return distance(own, a.color.map((v, k) => v + at(way, k) * t) as unknown as Rgb) < 1100
      }),
    )
    if (first.gap < 900 || edge[i] || mixed) settled[i] = first.face
  }

  // 面ごとに、少し広げた下敷き（隣の面との隙間を埋める）と、外羽・内羽・旗の明るさの段を重ねた面を作る。広い面から描く
  const counts = new Map<number, number>()
  for (const f of settled) if (f >= 0) counts.set(f, (counts.get(f) ?? 0) + 1)
  const under: StillFace[] = []
  const over: StillFace[] = []
  for (const [f] of [...counts].sort((a, b) => b[1] - a[1])) {
    const share = shares(2, i => (settled[i] === f ? 1 : 0))
    const wide = pathOf(contours(share, 0.22), 0.6, 12)
    // 決まった色の面には細い線があるので、ならし過ぎて途切れないようにする
    const fine = f >= FIXED && f < EYE ? shares(1, i => (settled[i] === f ? 1 : 0)) : share
    const exact = pathOf(contours(fine, 0.45), 0.5, 12)
    if (f >= FIXED) {
      const fill = hex((f >= EYE ? eyeColors[f - EYE] : means[f - FIXED]) as Rgb)
      under.push({ fill, d: wide })
      over.push({ fill, d: exact })
      continue
    }
    const part = PARTS[f] as (typeof PARTS)[number]
    const own = (i: number) => settled[i] === f && face[i] === f
    const weight = shares(4, i => (own(i) ? 1 : 0))
    const light = shares(4, i => (own(i) ? at(shade, i) : 0))
    const lightness = (i: number) => (at(weight, i) > 0.02 ? at(light, i) / at(weight, i) : 0)
    const values: number[] = []
    for (let i = 0; i < M; i += 3) if (settled[i] === f && lightness(i)) values.push(lightness(i))
    values.sort((a, b) => a - b)
    const levels = [0, 0.14, 0.38, 0.68, 0.9].map(t => at(values, Math.floor(t * (values.length - 1))))
    levels.forEach((level, j) => {
      const mid = Math.round((level + (levels[j + 1] ?? (values.at(-1) as number))) * 50) / 100
      if (j === 0) {
        under.push({ part, shade: mid, d: wide })
        over.push({ part, shade: mid, d: exact })
      } else {
        const bright = shares(2, i => (settled[i] === f && lightness(i) >= level ? 1 : 0))
        over.push({ part, shade: mid, d: pathOf(contours(bright, 0.48), 0.6, 120) })
      }
    })
  }
  const alpha = shares(1, i => at(neutral.data, source(i) + 3) / 255)
  return { outline: pathOf(contours(alpha, 0.5), 0.5, 14), faces: [...under, ...over].filter(l => l.d !== "") }
}

if (!process.argv[2]) throw new Error("使い方: bun scripts/bird-stills.ts <素材のフォルダ>")
const folder = resolve(process.argv[2])
for (const { id, data } of BIRD_KIND_VALUES) {
  const name = data.dir.slice("birds/".length)
  const palette = BIRD_PALETTE_VALUES.find(p => p.id === data.palette)
  const own = EYES[name]
  if (!palette || !own) throw new Error(`${id}: 元の配色か目の位置がありません`)
  const colors = PARTS.map(part => parseHex(palette.data[part]))
  const [neutral, ...masks] = ["neutral", ...PARTS].map(p => decode(join(folder, `${name}-${p}.png`))) as [
    Raster,
    ...Raster[],
  ]
  const stills = Object.fromEntries(FACINGS.map(f => [f, trace(neutral, masks, FACING_FRAMES[f], colors, own[f])]))
  const text = `${JSON.stringify(stills)}\n`
  writeFileSync(resolve(import.meta.dir, "../web/src/plugins/base/files", data.dir, BIRD_PICTURE_FILES.still), text)
  console.log(id, "止まった絵", `${Math.round(text.length / 1024)}KB`)
}
