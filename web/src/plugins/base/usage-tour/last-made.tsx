// 見せているツアーが作ったツアー用データを、形で引くフック（ツアー用の物にだけランドマークを付けるビューが使う）
import { usePluginState } from "../../../ui/plugin-state-hooks"
import { kit } from "../kit"
import { TOUR_RUN } from "../tour-run/state"
import { lastMade, MadeMailSchema, NOT_MADE } from "./usage-tour"

// 見せているツアーが作った、形 schema に合う一番あとの物（無ければ NOT_MADE）
export function useLastMade<S extends Parameters<typeof lastMade>[1]>(schema: S): ReturnType<typeof lastMade<S>> {
  return lastMade(usePluginState(kit, TOUR_RUN)?.made ?? {}, schema)
}

// 郵便 id が、見せているツアーが最後に届けた郵便か
export function useIsTourMail(): (id: string) => boolean {
  const made = useLastMade(MadeMailSchema)
  return id => made !== NOT_MADE && made.mail === id
}
