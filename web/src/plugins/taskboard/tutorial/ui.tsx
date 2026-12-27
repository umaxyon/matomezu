// チュートリアルのツアーの場面の絵を、列挙 tour-picture の値に結ぶ
import { ANSWER_PICTURE, ASK_PICTURE, ASSIGN_PICTURE, CHECK_PICTURE, END_PICTURE } from "."
import { AnswerPicture, AskPicture, AssignPicture, CheckPicture, EndPicture } from "./TutorialPictures"

export const TUTORIAL_PICTURES = {
  [ASK_PICTURE.id]: <AskPicture />,
  [ASSIGN_PICTURE.id]: <AssignPicture />,
  [ANSWER_PICTURE.id]: <AnswerPicture />,
  [CHECK_PICTURE.id]: <CheckPicture />,
  [END_PICTURE.id]: <EndPicture />,
}
