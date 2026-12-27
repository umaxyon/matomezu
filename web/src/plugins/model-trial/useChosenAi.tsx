// 試験のダイアログが選んでいる AI と、その AI の試験
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useRecords } from "../../plugin-api/ui"
import { useWorkroomRows } from "../base/ui"
import { TRIAL, type Trial } from "./trial"
import { type Candidate, candidatesOf, chosenOf, NOBODY } from "./venue"

// 見ている間に試験が終わったら、その AI を選んだまま（ほかの AI の試験中でも）、終わった試験で onEnded を呼ぶ
export function useChosenAi(onEnded: (ended: Trial) => void): {
  candidates: readonly Candidate[]
  chosen: Candidate | typeof NOBODY
  trial: Trial | undefined // 選んでいる AI の試験（試験中でなければ undefined）
  pick: (participant: string) => void
} {
  const candidates = candidatesOf(useWorkroomRows())
  const trials = useRecords(TRIAL.id, { where: [] })
  const [picked, pick] = useState<string>()
  const chosen = chosenOf(candidates, trials, picked)
  const trial = chosen === NOBODY ? undefined : trials.find(x => x.participant === chosen.participant)
  const seen = useRef(trial)
  const tellEnded = useEffectEvent(onEnded)
  useEffect(() => {
    if (trial) {
      seen.current = trial
      pick(trial.participant)
      return
    }
    const ended = seen.current
    if (ended === undefined || trials.some(x => x.id === ended.id)) return
    seen.current = undefined
    tellEnded(ended)
  }, [trial, trials])
  return { candidates, chosen, trial, pick }
}
