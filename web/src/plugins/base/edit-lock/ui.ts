// その場の編集の編集ロック（ウィジェット edit-lock。根に置き、何も描かない。EditLock.tsx）
import { defineWidget } from "../../../ui/layout"
import { kit } from "../kit"
import { EditLock } from "./EditLock"

export const EDIT_LOCK = defineWidget({ id: kit.name("edit-lock"), slots: ["root"], view: EditLock })
