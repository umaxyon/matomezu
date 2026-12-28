// ページ作成ダイアログ: タイプ args.type のページの名前と紙（紙・向き・可変ページか。PaperControls.tsx）を名前の列のある行に並べ、
// タイプが足すペイン（newPagePanes）があれば、線で分けてその下に置く。作る先（useNewPage.tsx。ステージのブックか、書庫のフォルダ）に作る。
// まとまるタイプのページは、入れるバインダが決まっていれば、そのバインダに足す。決まっていなければ、名前を聞いて新しいバインダ（そのページ 1 枚入り）を作る

import { useState } from "react"
import { useMessages } from "../../../ui/i18n"
import type { DialogProps, NewPageAdds } from "../../../ui/plugin"
import { useCatalog, useUiCatalog } from "../../../ui/store-context"
import { Dialog } from "../dialog-host/Dialog"
import { controlClass, Form, Line, ruleClass } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { TextField } from "../text/TextField"
import { NO_LINEUP } from "../utils/opened-lineup"
import type { NewPageDialogArgs } from "./commands"
import { usePaperControls } from "./PaperControls"
import { TYPE_SETTINGS_WIDTH } from "./TypeSettingsDialog"
import { type NewPage, useNewPage } from "./useNewPage"

// タイプのペインが何も足さないときの値
const NO_ADDS = (): NewPageAdds => ({ settings: {}, fields: {} })

export function NewPageDialog({ args, onClose }: DialogProps<NewPageDialogArgs>) {
  const t = useMessages(kit)
  const to = useNewPage(args)
  const type = useCatalog().core.pageTypes.get(args.type)
  if (to.lineup === NO_LINEUP || !type) return null
  return (
    <Dialog title={t("New {type}", { type: t(type.title) })} width={TYPE_SETTINGS_WIDTH} onClose={onClose}>
      <NewPageForm to={to} type={args.type} onDone={onClose} />
    </Dialog>
  )
}

function NewPageForm({ to, type, onDone }: { to: NewPage; type: string; onDone: () => void }) {
  const t = useMessages(kit)
  const Pane = useUiCatalog().newPagePanes.get(type)
  const { place, titles } = to
  // 新しいバインダを作るか（まとまるタイプで、入れるバインダが決まっていない）
  const newBinder = place === "new-binder"
  const [title, setTitle] = useState(newBinder ? titles.binder : titles.page)
  const [adds, setAdds] = useState<(title: string) => NewPageAdds>(() => NO_ADDS)
  const paper = usePaperControls(to.lineup, type, place)
  const into = newBinder ? { into: { newBinder: title } } : place === "lineup" ? {} : { into: place }
  const pageTitle = newBinder ? titles.page : title
  return (
    <Form
      submit={t("Create")}
      ready={title.trim() !== ""}
      onSubmit={() => {
        const { settings, fields } = adds(pageTitle)
        to.add(
          {
            type,
            title: pageTitle,
            ...paper.patch,
            ...into,
            ...(Object.keys(settings).length > 0 ? { settings } : {}),
            ...(Object.keys(fields).length > 0 ? { fields } : {}),
          },
          onDone,
        )
      }}
    >
      <Line label={t("Name")}>
        <TextField
          aria-label={t("Name")}
          className={controlClass}
          value={title}
          autoFocus
          onChange={e => setTitle(e.target.value)}
        />
      </Line>
      {paper.controls}
      {Pane && (
        <>
          <div className={ruleClass} />
          <Pane title={pageTitle} onChange={build => setAdds(() => build)} />
        </>
      )}
    </Form>
  )
}
