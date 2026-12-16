// チケットスクリーンの使い方のツアーのスポットが指すランドマーク。どれもツアー用のチケットを見せているチケットスクリーンの物だけで、
// そのスクリーンは、ツアーが始めに開く（スポットの madeScreen）。ref は ticket-refs.tsx
import { kit } from "../kit"

const LANDMARK = "@matomezu/base:landmark"

export const TICKET_WHOLE_LANDMARK = kit.defineEnumValue({
  id: "ticket-whole",
  enum: LANDMARK,
  title: "Ticket screen of the tour",
  aiDescription: "The whole ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_NUMBER_LANDMARK = kit.defineEnumValue({
  id: "ticket-number",
  enum: LANDMARK,
  title: "Number and tags of a ticket",
  aiDescription:
    "The number of the ticket and its tags beside it, on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_ASSIGNEES_LANDMARK = kit.defineEnumValue({
  id: "ticket-assignees",
  enum: LANDMARK,
  title: "Assignees of a ticket",
  aiDescription:
    "The assignees of the ticket (the AIs that take it), on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_STEPS_LANDMARK = kit.defineEnumValue({
  id: "ticket-steps",
  enum: LANDMARK,
  title: "Priority and volume of a ticket",
  aiDescription:
    "The sliders of the priority and the volume of the ticket, on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_TAGS_LANDMARK = kit.defineEnumValue({
  id: "ticket-tags",
  enum: LANDMARK,
  title: "Tags of a ticket",
  aiDescription:
    "The tags of the ticket and the button that attaches one, on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_STORY_LANDMARK = kit.defineEnumValue({
  id: "ticket-story",
  enum: LANDMARK,
  title: "Story of a ticket",
  aiDescription:
    "The choice of the story the ticket is in, on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_BODY_LANDMARK = kit.defineEnumValue({
  id: "ticket-body",
  enum: LANDMARK,
  title: "Body of a ticket",
  aiDescription:
    "The body of the ticket, at the right of the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_HISTORY_LANDMARK = kit.defineEnumValue({
  id: "ticket-history",
  enum: LANDMARK,
  title: "History of a ticket",
  aiDescription:
    "The ticket history, on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_WORK_BOOK_LANDMARK = kit.defineEnumValue({
  id: "ticket-work-book",
  enum: LANDMARK,
  title: "Work book of a ticket",
  aiDescription:
    "The button that shows the work book of the ticket, on the ticket screen. It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_LOCK_LANDMARK = kit.defineEnumValue({
  id: "ticket-lock",
  enum: LANDMARK,
  title: "Lock button of a ticket",
  aiDescription:
    "The button that locks the ticket, on the ticket screen (the delete button appears at its left once the ticket is done). It is there only during the usage tour that opens a ticket made for it.",
  data: {},
})

export const TICKET_LANDMARKS = [
  TICKET_WHOLE_LANDMARK,
  TICKET_NUMBER_LANDMARK,
  TICKET_ASSIGNEES_LANDMARK,
  TICKET_STEPS_LANDMARK,
  TICKET_TAGS_LANDMARK,
  TICKET_STORY_LANDMARK,
  TICKET_BODY_LANDMARK,
  TICKET_HISTORY_LANDMARK,
  TICKET_WORK_BOOK_LANDMARK,
  TICKET_LOCK_LANDMARK,
]
