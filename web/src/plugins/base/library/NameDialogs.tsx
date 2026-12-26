// 書庫の画面から、名前を決めるダイアログ: フォルダを作る（アクション folder-create）と、エントリの名前を変える（アクション entry-rename）
import { type ReactNode, useState } from "react"
import { placeOf } from "../../../core/entries"
import { titleOf } from "../../../core/entry-titles"
import { useMessages, useT } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useCatalog, useReadState } from "../../../ui/store-context"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { useActions } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { controlClass, Field, Form, Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { refusalMessage } from "../utils"
import { whenAnswered } from "../utils/performed"
import { titleTaken } from "../utils/refusal"
import { ENTRY_RENAME, FOLDER_CREATE } from "./entry-move"
import { useReadNaming } from "./hooks"

// 名前の入力Form。書いた名前は、行えるまで書きかけ置き場に form の名前で預ける。submit が行い、その答えを返す。行えたら閉じ、断られたら断りを入力Formの下に出す（常駐へ送ったなら、常駐の答えで）
function NameForm({
  form,
  label,
  button,
  initial,
  refusedAs,
  submit,
  onDone,
}: {
  form: string
  label: string
  button: string
  initial: string
  refusedAs: Parameters<typeof kit.message>[0] // 断りの理由が無いときの文言
  submit(title: string): Parameters<typeof whenAnswered<unknown>>[0]
  onDone(): void
}) {
  const t = useMessages(kit)
  const anyT = useT()
  const catalog = useCatalog().core
  const [title, setTitle] = useUnfinishedText(kit, { form }, initial)
  const [problem, setProblem] = useState<ReactNode>(null)
  return (
    <Form
      submit={button}
      ready={title.trim() !== "" && title.trim() !== initial}
      onSubmit={() => {
        whenAnswered(submit(title), done => {
          if (done.ok) return onDone()
          setProblem(
            titleTaken(done) ? t("The name is taken") : anyT(refusalMessage(catalog, done, kit.message(refusedAs))),
          )
        })
      }}
    >
      <Field label={label}>
        {id => (
          <TextField
            id={id}
            className={controlClass}
            value={title}
            autoFocus
            onFocus={e => e.target.select()}
            onChange={e => setTitle(e.target.value)}
          />
        )}
      </Field>
      {problem && <Problem>{problem}</Problem>}
    </Form>
  )
}

// フォルダ into（書庫ホームかフォルダ）に、フォルダを作る
export function LibraryNewFolderDialog({ args, onClose }: DialogProps<{ into: string }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  return (
    <Dialog title={t("New folder")} onClose={onClose}>
      <NameForm
        form={`folder-create:${args.into}`}
        label={t("Folder name")}
        button={t("Create")}
        initial=""
        refusedAs="Could not create"
        onDone={onClose}
        submit={title => perform(FOLDER_CREATE.id, { title, into: args.into })}
      />
    </Dialog>
  )
}

// エントリ entry の名前を変える
export function LibraryRenameDialog({ args, onClose }: DialogProps<{ entry: string }>) {
  const t = useMessages(kit)
  const { perform } = useActions()
  const read = useReadState()
  const naming = useReadNaming()
  // 開いたときの名前（無ければ空）
  const [was] = useState(() => {
    const s = read()
    const kind = placeOf(s.folders, args.entry)?.ref.kind
    return (kind && titleOf(s, kind, args.entry, naming())) ?? ""
  })
  return (
    <Dialog title={t("Rename")} onClose={onClose}>
      <NameForm
        form={`entry-rename:${args.entry}`}
        label={t("Name")}
        button={t("Rename")}
        initial={was}
        refusedAs="Could not rename"
        onDone={onClose}
        submit={title => perform(ENTRY_RENAME.id, { entry: args.entry, title })}
      />
    </Dialog>
  )
}
