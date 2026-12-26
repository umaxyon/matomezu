// クラスの箱とテーブルの箱のダイアログ: 箱の追加と編集（名前、クラスはステレオタイプと抽象も。表示は「ページの設定」か簡略かフル）と、
// 行の追加と編集（属性・操作・列で入力Formが違う。操作の引数は 1 つの文字で "email: String, n: int"）。編集だけに「行を削除」がある
import { type ReactNode, useId, useState } from "react"
import {
  type MessageKey,
  NO_ITEM,
  NO_OUTERMOST,
  type ShapeAddArgs,
  type ShapeEditArgs,
  WRITTEN,
} from "../../../plugin-api"
import { type DialogProps, useHoldUnfinished, useItem, useMessages, usePerform } from "../../../plugin-api/ui"
import {
  ActionButton,
  Choices,
  ChoiceText,
  Dialog,
  Field,
  Form,
  InheritChoices,
  NO_CHOICE,
  rowClass,
  Switch,
  TextField,
  useOutermostOf,
} from "../../base/ui"
import { ROW_ADD, ROW_REMOVE, ROW_UPDATE, type Section, sectionOfRow } from "./actions"
import { CLASS, TABLE } from "./boxes"
import { kit } from "./kit"
import {
  ACCESSES,
  type Access,
  AttrPropsSchema,
  ColumnPropsSchema,
  type Display,
  KEYS,
  type Key,
  OpPropsSchema,
} from "./model"

function useT() {
  return useMessages(kit)
}

// 書きかけの預け先: ページと、入力Form の名前の頭（ダイアログと、直す物の id）
interface Held {
  page: string
  form: string
}

// 1 行の文字の入力Form。保存した値 saved と違う間は、書きかけ置き場に名前 held.form と field で預ける。
// 戻すときは、同じダイアログの入力Form が続けて onChange を呼ぶ（受ける側は、前の値に重ねる）
function Text({
  held,
  field,
  label,
  saved,
  value,
  onChange,
}: {
  held: Held
  field: string
  label: string
  saved: string
  value: string
  onChange: (v: string) => void
}) {
  useHoldUnfinished(kit, { on: { page: held.page }, form: `${held.form}:${field}` }, saved, value, onChange)
  return (
    <Field label={label}>{id => <TextField id={id} value={value} onChange={e => onChange(e.target.value)} />}</Field>
  )
}

function DisplayChoices({
  value,
  onChange,
}: {
  value: Display | undefined
  onChange: (v: Display | undefined) => void
}) {
  const t = useT()
  return (
    <InheritChoices
      label={t("Display")}
      inherit={{ label: t("Page setting"), title: t("Follow the page setting") }}
      value={value ?? NO_CHOICE}
      options={[
        { value: "full", label: t("Full"), icon: <ChoiceText>{t("Full")}</ChoiceText> },
        { value: "brief", label: t("Brief"), icon: <ChoiceText>{t("Brief")}</ChoiceText> },
      ]}
      onChange={v => onChange(v === NO_CHOICE ? undefined : v)}
    />
  )
}

function BoxDialog({
  title,
  submit,
  children,
  ready = true,
  onSubmit,
  onClose,
  extra,
}: {
  title: MessageKey
  submit: MessageKey
  children: ReactNode
  ready?: boolean
  onSubmit: () => void
  onClose: () => void
  extra?: ReactNode
}) {
  const t = useT()
  const form = useId()
  return (
    <Dialog
      title={t(title)}
      onClose={onClose}
      actions={
        <>
          <ActionButton onClick={onClose}>{t("Cancel")}</ActionButton>
          <ActionButton form={form} primary disabled={!ready}>
            {t(submit)}
          </ActionButton>
        </>
      }
    >
      <Form id={form} ready={ready} onSubmit={onSubmit}>
        {children}
        {extra}
      </Form>
    </Dialog>
  )
}

interface ClassLook {
  name: string
  stereotype: string
  abstract: boolean
  display?: Display
}

const NEW_CLASS: ClassLook = { name: "", stereotype: "", abstract: false }

function ClassFields({
  held,
  saved,
  look,
  onChange,
}: {
  held: Held
  saved: ClassLook
  look: ClassLook
  onChange: (change: Partial<ClassLook>) => void
}) {
  const t = useT()
  return (
    <>
      <Text
        held={held}
        field="name"
        label={t("Class name")}
        saved={saved.name}
        value={look.name}
        onChange={name => onChange({ name })}
      />
      <Text
        held={held}
        field="stereotype"
        label={t("Stereotype")}
        saved={saved.stereotype}
        value={look.stereotype}
        onChange={stereotype => onChange({ stereotype })}
      />
      <Switch label={t("Abstract")} checked={look.abstract} onChange={abstract => onChange({ abstract })} />
      <DisplayChoices value={look.display} onChange={display => onChange({ display })} />
    </>
  )
}

const classProps = (l: ClassLook) => ({ ...l, display: l.display ?? null })

export function AddClassDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const outermost = useOutermostOf()
  const [look, setLook] = useState(NEW_CLASS)
  const add = () => {
    const { display, ...rest } = look
    if (args.place(display ? { ...rest, display } : rest) === WRITTEN) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Add class")}
      submit={kit.message("Add")}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    >
      <ClassFields
        held={{ page: args.page, form: "class-add" }}
        saved={NEW_CLASS}
        look={look}
        onChange={change => setLook(l => ({ ...l, ...change }))}
      />
    </BoxDialog>
  )
}

export function EditClassDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const item = useItem(args.page, args.item, CLASS.id)
  const found = item === NO_ITEM ? undefined : item
  const [look, setLook] = useState<ClassLook | null>(null)
  if (!found) return null
  const saved: ClassLook = {
    name: found.props.name,
    stereotype: found.props.stereotype,
    abstract: found.props.abstract,
    display: found.props.display,
  }
  const now = look ?? saved
  const update = () => {
    if (args.update(classProps(now)) === WRITTEN) onClose()
  }
  return (
    <BoxDialog title={kit.message("Edit class")} submit={kit.message("OK")} onSubmit={update} onClose={onClose}>
      <ClassFields
        held={{ page: args.page, form: `class:${args.item}` }}
        saved={saved}
        look={now}
        onChange={change => setLook(l => ({ ...(l ?? saved), ...change }))}
      />
    </BoxDialog>
  )
}

export function AddTableDialog({ args, onClose }: DialogProps<ShapeAddArgs>) {
  const t = useT()
  const outermost = useOutermostOf()
  const [name, setName] = useState("")
  const [display, setDisplay] = useState<Display | undefined>(undefined)
  const add = () => {
    if (args.place(display ? { name, display } : { name }) === WRITTEN) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Add table")}
      submit={kit.message("Add")}
      ready={outermost !== NO_OUTERMOST}
      onSubmit={add}
      onClose={onClose}
    >
      <Text
        held={{ page: args.page, form: "table-add" }}
        field="name"
        label={t("Table name")}
        saved=""
        value={name}
        onChange={setName}
      />
      <DisplayChoices value={display} onChange={setDisplay} />
    </BoxDialog>
  )
}

export function EditTableDialog({ args, onClose }: DialogProps<ShapeEditArgs>) {
  const t = useT()
  const item = useItem(args.page, args.item, TABLE.id)
  const found = item === NO_ITEM ? undefined : item
  const [look, setLook] = useState<{ name: string; display?: Display } | null>(null)
  if (!found) return null
  const now = look ?? { name: found.props.name, display: found.props.display }
  const update = () => {
    if (args.update({ name: now.name, display: now.display ?? null }) === WRITTEN) onClose()
  }
  return (
    <BoxDialog title={kit.message("Edit table")} submit={kit.message("OK")} onSubmit={update} onClose={onClose}>
      <Text
        held={{ page: args.page, form: `table:${args.item}` }}
        field="name"
        label={t("Table name")}
        saved={found.props.name}
        value={now.name}
        onChange={name => setLook({ ...now, name })}
      />
      <DisplayChoices value={now.display} onChange={display => setLook({ ...now, display })} />
    </BoxDialog>
  )
}

// 行の入力Form（区画ごと）。props は行の項目（既定を埋めた形）
type RowProps = Record<string, unknown>
const START: Record<Section, RowProps> = {
  attrs: AttrPropsSchema.parse({ name: "" }),
  ops: OpPropsSchema.parse({ name: "" }),
  columns: ColumnPropsSchema.parse({ name: "" }),
}
const ACCESS_MARK: Record<Access, string> = { public: "+", private: "-", protected: "#", package: "~" }
const KEY_TEXT: Record<Key, string> = { none: "—", pk: "PK", fk: "FK", pkfk: "PK FK" }

function RowFields({
  held,
  section,
  saved,
  row,
  onChange,
}: {
  held: Held
  section: Section
  saved: RowProps
  row: RowProps
  onChange: (change: RowProps) => void
}) {
  const t = useT()
  const set = (k: string) => (v: unknown) => onChange({ [k]: v })
  const text = (k: string, label: string) => (
    <Text
      held={held}
      field={k}
      label={label}
      saved={String(saved[k] ?? "")}
      value={String(row[k] ?? "")}
      onChange={set(k)}
    />
  )
  const bool = (k: string) => row[k] === true
  if (section === "columns")
    return (
      <>
        <Choices
          label={t("Key")}
          value={row.key as Key}
          options={KEYS.map(k => ({ value: k, label: KEY_TEXT[k], icon: <ChoiceText>{KEY_TEXT[k]}</ChoiceText> }))}
          onChange={set("key")}
        />
        {text("name", t("Column name"))}
        {text("type", t("Type"))}
        <Switch label={t("NULL allowed")} checked={bool("nullable")} onChange={set("nullable")} />
      </>
    )
  return (
    <>
      <Choices
        label={t("Visibility")}
        value={row.access as Access}
        options={ACCESSES.map(a => ({
          value: a,
          label: t(VISIBILITY[a]),
          icon: <ChoiceText>{ACCESS_MARK[a]}</ChoiceText>,
        }))}
        onChange={set("access")}
      />
      {text("name", t("Name"))}
      {section === "ops" && text("params", t("Parameters"))}
      {text("type", section === "ops" ? t("Return type") : t("Type"))}
      <Switch label={t("Static")} checked={bool("static")} onChange={set("static")} />
      {section === "ops" && <Switch label={t("Abstract")} checked={bool("abstract")} onChange={set("abstract")} />}
    </>
  )
}

const VISIBILITY = { public: "Public", private: "Private", protected: "Protected", package: "Package" } as const

export function AddRowDialog({ args, onClose }: DialogProps<{ page: string; box: string; section: Section }>) {
  const perform = usePerform()
  const [row, setRow] = useState<RowProps>(START[args.section])
  const add = () => {
    if (perform(ROW_ADD.id, { box: args.box, section: args.section, props: row }, { page: args.page }).ok) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Add row")}
      submit={kit.message("Add")}
      ready={String(row.name ?? "").trim() !== ""}
      onSubmit={add}
      onClose={onClose}
    >
      <RowFields
        held={{ page: args.page, form: `row-add:${args.box}:${args.section}` }}
        section={args.section}
        saved={START[args.section]}
        row={row}
        onChange={change => setRow(r => ({ ...r, ...change }))}
      />
    </BoxDialog>
  )
}

export function EditRowDialog({ args, onClose }: DialogProps<{ page: string; box: string; row: string }>) {
  const t = useT()
  const perform = usePerform()
  const cls = useItem(args.page, args.box, CLASS.id)
  const table = useItem(args.page, args.box, TABLE.id)
  const box = (cls !== NO_ITEM ? cls : table !== NO_ITEM ? table : undefined) as
    | (Parameters<typeof sectionOfRow>[0] & Record<string, unknown>)
    | undefined
  const [edited, setEdited] = useState<RowProps | null>(null)
  const section = box ? sectionOfRow(box, args.row) : null
  const start = box && section ? (box[section] ?? []).find(r => r.id === args.row)?.props : undefined
  if (!section || !start) return null
  const row = edited ?? start
  const update = () => {
    if (perform(ROW_UPDATE.id, { box: args.box, row: args.row, props: row }, { page: args.page }).ok) onClose()
  }
  const remove = () => {
    if (perform(ROW_REMOVE.id, { box: args.box, rows: [args.row] }, { page: args.page }).ok) onClose()
  }
  return (
    <BoxDialog
      title={kit.message("Edit row")}
      submit={kit.message("OK")}
      ready={String(row.name ?? "").trim() !== ""}
      onSubmit={update}
      onClose={onClose}
      extra={
        <div className={rowClass}>
          <ActionButton danger onClick={remove}>
            {t("Delete row")}
          </ActionButton>
        </div>
      }
    >
      <RowFields
        held={{ page: args.page, form: `row:${args.box}:${args.row}` }}
        section={section}
        saved={start}
        row={row}
        onChange={change => setEdited(r => ({ ...(r ?? start), ...change }))}
      />
    </BoxDialog>
  )
}
