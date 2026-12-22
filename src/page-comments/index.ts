// pomade-kit/page-comments — comments on the text of a rendered page: a script that runs in the page or the
// frame, reports what is selected there and draws the marks, and the host's side of talking to it. The
// host keeps the comments; the page gets ids and anchors.

export { PAGE_COMMENTS_NEXT, pageCommentsCall, pageCommentsPost, pageCommentsScript } from "./inject.js";
export {
  MARK_ID_MAX,
  PAGE_ADDRESS_MAX,
  PAGE_MARKS_MAX,
  readPageAnchor,
  readPageMessages,
  SELECTION_HEADING_MAX,
  SELECTION_TEXT_MAX,
  type HostMessage,
  type MarkLook,
  type PageAnchor,
  type PageBox,
  type PageMark,
  type PageMessage,
  type PageSelection,
  type SelectionPlace,
} from "./messages.js";
export type { TextAnchor } from "./anchor.js";
