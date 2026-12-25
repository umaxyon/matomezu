// The curve being drawn, and the selected point of a placed curve. Commands read this; the slide layer writes it.

import type { CurveJoin, PenPoint } from "./curve"

export interface CurveDraw {
  points: PenPoint[]
  join: CurveJoin
}

export interface CurvePointPick {
  item: string
  index: number
}

let drawing: CurveDraw | null = null
let picked: CurvePointPick | null = null
let version = 0
const listeners = new Set<() => void>()

const notify = () => {
  version += 1
  for (const listener of listeners) listener()
}

export const curveDrawOf = (): CurveDraw | null => drawing
export const curvePointPickOf = (): CurvePointPick | null => picked
export const curveDrawVersion = (): number => version

export function subscribeCurveDraw(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setCurveDraw(next: CurveDraw | null): void {
  drawing = next
  notify()
}

export function setCurvePointPick(next: CurvePointPick | null): void {
  picked = next
  notify()
}
