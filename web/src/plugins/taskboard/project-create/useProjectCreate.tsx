// プロジェクトを作る入力の組（プロジェクト作成ステッパーが使う）: プロジェクト名とチケットプレフィクス（打つまでは、ほかのプロジェクトと重ならない A-・B-… の最初の物を出す。freePrefix）。
// 打ちかけの名前は預ける（ようこその所とダイアログで同じ）。ストーリープレフィクスは S のまま出さない（S がほかのプロジェクトのチケットプレフィクスで使えなければ、その入力も出す）。
// 作るのはプロジェクトを作るアクション 1 回で、常駐の答えを待つ（断られたら入力の下に出す）。作ったプロジェクトは、出しているタスクボードを選んであれば、そこに足す
import { type ReactNode, useId, useState } from "react"
import { useActions, useCoreCatalog, useMessages, useRecords, useUnfinishedText } from "../../../plugin-api/ui"
import { refusalMessage } from "../../base"
import { controlClass, Field, Form, Problem, TextField } from "../../base/ui"
import { useBoardSettings } from "../board/useBoardSettings"
import { kit } from "../kit"
import { PROJECT, PROJECT_NAME_MAX } from "../project"
import { PROJECT_ADD } from "../project/actions"
import { freePrefix, STORY_PREFIX_DEFAULT } from "../project/project"
import { PrefixFields, prefixState, Required } from "../project-settings/PrefixFields"
import { ticketLabel } from "../ticket/label"

export interface ProjectCreate {
  form: string // 入力を包む form の id（作るボタンの form に渡す）
  refused: boolean // 作ろうとして断られたか
  ready: boolean // 作れるか（答えを待つ間でなく、名前があり、プレフィクスが打ち方に合い、重ならない）
  view: ReactNode // 入力と断りの文
}

// 作ったプロジェクト: id と名前と、それがタスクボードに出るか（出すプロジェクトを選んでいない間は全部出る）
export interface MadeProject {
  project: string
  name: string
  onBoard: boolean
}

// onMade は、作れたときに、作ったプロジェクトで呼ぶ。onMaking は、作る前に true、断られたら false で呼ぶ（作れたプロジェクトは onMade より先に表に入るので、表を見て出し入れする所が使う）
export function useProjectCreate(
  onMade: (made: MadeProject) => void,
  onMaking?: (making: boolean) => void,
): ProjectCreate {
  const t = useMessages(kit)
  const catalog = useCoreCatalog()
  const actions = useActions()
  const board = useBoardSettings()
  const form = useId()
  const [name, setName, settle] = useUnfinishedText(kit, { form: "project-create" }, "")
  const [typed, setPrefix] = useState<string | null>(null)
  const [storyPrefix, setStoryPrefix] = useState(STORY_PREFIX_DEFAULT)
  const [refused, setRefused] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false) // 常駐の答えを待つ間（作った物は答えの前に表へ入り、次の空いたプレフィクスで作れてしまうので、押し重ねを止める）
  const others = useRecords(PROJECT.id, { where: [] })
  const prefix = typed ?? freePrefix(others)
  const prefixes = prefixState(prefix, storyPrefix, others)
  // 既定のストーリープレフィクスが使えない時（と、打ち直した後）だけ、その入力を出す
  const storyNeeded =
    storyPrefix !== STORY_PREFIX_DEFAULT || prefixState(prefix, STORY_PREFIX_DEFAULT, others).storyPrefixTaken
  const nameMissing = name.trim() === ""
  const ready = !waiting && !nameMissing && prefixes.ready

  const make = async () => {
    const made = name.trim()
    onMaking?.(true)
    setWaiting(true)
    const done = await actions.performConfirmed(PROJECT_ADD.id, {
      name: made,
      prefix: prefix.trim(),
      storyPrefix: storyPrefix.trim(),
    })
    setWaiting(false)
    if (!done.ok) {
      onMaking?.(false)
      setRefused(t(refusalMessage(catalog, done, kit.message("Could not make the project"))))
      return
    }
    const project = (done.result as { project?: unknown } | undefined)?.project
    if (typeof project !== "string") return
    const added = board.shown !== undefined && board.canChange
    if (added) board.setShown([...(board.shown ?? []), project])
    settle()
    onMade({ project, name: made, onBoard: board.shown === undefined || added })
  }

  const view = (
    <Form id={form} ready={ready} onSubmit={() => void make()}>
      <Field label={t("Project name")} aside={nameMissing && <Required text={t("Required")} />}>
        {id => (
          <TextField
            id={id}
            className={controlClass}
            aria-invalid={nameMissing}
            maxLength={PROJECT_NAME_MAX}
            value={name}
            onChange={e => setName(e.target.value)}
          />
        )}
      </Field>
      <PrefixFields
        prefix={prefix}
        storyPrefix={storyPrefix}
        others={others}
        onPrefix={setPrefix}
        onStoryPrefix={setStoryPrefix}
        storyShown={storyNeeded}
        hint={prefixes.prefixMissing ? undefined : t("Numbers start at {label}", { label: ticketLabel(prefix, 1) })}
      />
      {refused && <Problem>{refused}</Problem>}
    </Form>
  )
  return { form, refused: refused !== null, ready, view }
}
