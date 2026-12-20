// チケットスクリーンの物に、使い方のツアー「チケット」のランドマーク（ticket-landmarks.ts）を付ける ref。
// ツアー用のチケットのスクリーンでだけ付け、ほかのチケットでは undefined
import { NO_TOUR_DATA, useLandmarkRef } from "../../base/ui"
import {
  TICKET_ASSIGNEES_LANDMARK,
  TICKET_BODY_LANDMARK,
  TICKET_HISTORY_LANDMARK,
  TICKET_LOCK_LANDMARK,
  TICKET_NUMBER_LANDMARK,
  TICKET_STEPS_LANDMARK,
  TICKET_STORY_LANDMARK,
  TICKET_TAGS_LANDMARK,
  TICKET_WHOLE_LANDMARK,
  TICKET_WORK_BOOK_LANDMARK,
} from "./ticket-landmarks"
import { useTourProjectMade } from "./useTourProject"

// チケット ticket のスクリーンの ref
export function useTicketTour(ticket: string) {
  const made = useTourProjectMade()
  const refs = {
    whole: useLandmarkRef<HTMLElement>(TICKET_WHOLE_LANDMARK.id),
    number: useLandmarkRef<HTMLSpanElement>(TICKET_NUMBER_LANDMARK.id),
    assignees: useLandmarkRef<HTMLDivElement>(TICKET_ASSIGNEES_LANDMARK.id),
    steps: useLandmarkRef<HTMLDivElement>(TICKET_STEPS_LANDMARK.id),
    tags: useLandmarkRef<HTMLSpanElement>(TICKET_TAGS_LANDMARK.id),
    story: useLandmarkRef<HTMLDivElement>(TICKET_STORY_LANDMARK.id),
    body: useLandmarkRef<HTMLDivElement>(TICKET_BODY_LANDMARK.id),
    history: useLandmarkRef<HTMLDivElement>(TICKET_HISTORY_LANDMARK.id),
    workBook: useLandmarkRef<HTMLButtonElement>(TICKET_WORK_BOOK_LANDMARK.id),
    lock: useLandmarkRef<HTMLSpanElement>(TICKET_LOCK_LANDMARK.id),
  }
  return made !== NO_TOUR_DATA && made.props.ticket === ticket ? refs : undefined
}
