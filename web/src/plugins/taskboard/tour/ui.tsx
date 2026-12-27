// 使い方のツアー「チケット」の絵を、列挙 tour-picture の値に結ぶ
import { TICKET_NUMBER_PICTURE } from "."
import { TicketNumberPicture } from "./TicketNumberPicture"

export const TICKET_NUMBER_PICTURES = { [TICKET_NUMBER_PICTURE.id]: <TicketNumberPicture /> }
