// ブックを作るダイアログ: 名前を決めて作り（アクション book-create）、そのステージで開く。
// 出来るのはページの無いブック（ブックはタイプを持たない。ページは、開いたあとにページタブの＋から、タイプを選んで足す）

import { type ReactNode, useState } from "react"
import type { Performed } from "../../../store/actions"
import { useMessages, useT } from "../../../ui/i18n"
import type { DialogProps } from "../../../ui/plugin"
import { useUnfinishedText } from "../../../ui/unfinished-hooks"
import { useCoreCatalog } from "../../../ui/view-hooks"
import { Dialog } from "../dialog-host/Dialog"
import { controlClass, Field, Form, Problem } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { whenAnswered } from "../utils/performed"
import { refusalMessage, titleTaken } from "../utils/refusal"
import type { BOOK_CREATE } from "./book-create"
import { useCreateBook } from "./useCreateBook"

export function NewBookDialog({ onClose }: DialogProps) {
  const t = useMessages(kit)
  return (
    <Dialog title={t("New book")} onClose={onClose}>
      <NewBookForm form="book-create" onDone={onClose} create={useCreateBook()} />
    </Dialog>
  )
}

// 名前を決めて作る入力Form。書いた名前は、作るまで書きかけ置き場に預ける（form は預ける名前）。create が作って開く（答えを返す。作る所が無ければ null）
export function NewBookForm({
  form,
  onDone,
  create: createAndOpen,
}: {
  form: string
  onDone: () => void
  create: (args: { title: string }) => Performed<typeof BOOK_CREATE.id> | null
}) {
  const t = useMessages(kit)
  const [title, setTitle] = useUnfinishedText(kit, { form }, "")
  const anyT = useT()
  const catalog = useCoreCatalog()
  const [problem, setProblem] = useState<ReactNode>(null) // 断られたわけ
  return (
    <Form
      submit={t("Create")}
      ready={title.trim() !== ""}
      onSubmit={() => {
        const done = createAndOpen({ title })
        if (done === null) return setProblem(null)
        // 常駐へ送ったなら、常駐の答えで閉じるか断りを出す
        whenAnswered(done, settled => {
          if (settled.ok) return onDone()
          setProblem(
            titleTaken(settled)
              ? t("The name is taken")
              : anyT(refusalMessage(catalog, settled, kit.message("Could not create"))),
          )
        })
      }}
    >
      <Field label={t("Book name")}>
        {id => (
          <TextField
            id={id}
            className={controlClass}
            value={title}
            autoFocus
            onChange={e => setTitle(e.target.value)}
          />
        )}
      </Field>
      {problem && <Problem>{problem}</Problem>}
    </Form>
  )
}
