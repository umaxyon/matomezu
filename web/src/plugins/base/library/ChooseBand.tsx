// 選んでいる間の帯: 書庫の画面の上に、何を選んでいるか（「B に置く参照を選ぶ」か「X の参照を置くブックを選ぶ」か「<タイプ> を選ぶ」）と［取消］を出す（選んでいる間だけ。書庫のスクリーンは、その間は自分の帯を出さない）

import { titleOf } from "../../../core/entry-titles"
import { useCommand } from "../../../ui/commands"
import { useMessages } from "../../../ui/i18n"
import { useCatalog, useMatomezuState } from "../../../ui/store-context"
import { ActionButton } from "../dialog-host/FormParts"
import { kit } from "../kit"
import { OneLineText } from "../text/OneLineText"
import type { Choosing, ChoosingAttached, ChoosingPage } from "./choosing"
import { useNameOf, useReadNaming } from "./hooks"
import styles from "./LibraryView.module.css"
import { NO_TITLE } from "./library-rows"
import { LIBRARY_CHOOSE_CANCEL } from "./screen"

export function ChooseBand({ choosing }: { choosing: Choosing }) {
  return choosing.choose === "page" ? (
    <ChoosePageBand choosing={choosing} />
  ) : choosing.choose === "attached" ? (
    <ChooseAttachedBand />
  ) : (
    <ChooseReferenceBand choosing={choosing} />
  )
}

// コマンドに渡すページを選んでいる間の帯（「<タイプ> を選ぶ」と［取消］）
function ChoosePageBand({ choosing }: { choosing: ChoosingPage }) {
  const t = useMessages(kit)
  const cancel = useCommand(LIBRARY_CHOOSE_CANCEL.id)
  const type = useCatalog().core.pageTypes.get(choosing.pageType)?.title
  return (
    <div className={styles.chooseBand} role="status">
      <OneLineText
        className={styles.chooseWhat}
        text={t("Choose {type}", { type: type === undefined ? choosing.pageType : t(type) })}
      />
      <ActionButton raised onClick={() => cancel.run()}>
        {t("Cancel choosing")}
      </ActionButton>
    </div>
  )
}

// 郵便に添える物を選んでいる間の帯
function ChooseAttachedBand() {
  const t = useMessages(kit)
  const cancel = useCommand(LIBRARY_CHOOSE_CANCEL.id)
  return (
    <div className={styles.chooseBand} role="status">
      <OneLineText className={styles.chooseWhat} text={t("Choose what to attach")} />
      <ActionButton raised onClick={() => cancel.run()}>
        {t("Cancel choosing")}
      </ActionButton>
    </div>
  )
}

function ChooseReferenceBand({ choosing }: { choosing: Exclude<Choosing, ChoosingPage | ChoosingAttached> }) {
  const t = useMessages(kit)
  const nameOf = useNameOf()
  const naming = useReadNaming()
  const cancel = useCommand(LIBRARY_CHOOSE_CANCEL.id)
  const id = choosing.choose === "referred" ? choosing.book : choosing.of.id
  const kind = choosing.choose === "book" && choosing.of.kind === "page" ? "page" : "folder"
  const title = useMatomezuState(s => titleOf(s, kind, id, naming()) ?? NO_TITLE)
  const name = nameOf({ id, title })
  return (
    <div className={styles.chooseBand} role="status">
      <OneLineText
        className={styles.chooseWhat}
        text={
          choosing.choose === "referred"
            ? t("Choose a reference to place in {book}", { book: name })
            : t("Choose a book to place a reference to {name} in", { name })
        }
      />
      <ActionButton raised onClick={() => cancel.run()}>
        {t("Cancel choosing")}
      </ActionButton>
    </div>
  )
}
