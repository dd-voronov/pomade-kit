// pomade-kit/page-comments — comments on a rendered page: a script that runs in the page or the frame, reports the
// text selected and the blocks and areas picked there and draws the marks, and the host's side of talking to it. The
// host keeps the comments; the page gets ids and anchors.

export { PAGE_COMMENTS_NEXT, pageCommentsCall, pageCommentsPost, pageCommentsScript } from "./inject.js";
export {
  AREA_BLOCKS_MAX,
  BLOCK_LABEL_MAX,
  BLOCK_PATH_MAX,
  BLOCK_ROLES,
  MARK_ID_MAX,
  MENU_WORD_MS,
  PAGE_ADDRESS_MAX,
  PAGE_MARKS_MAX,
  pictureBox,
  readPageAnchor,
  readPageMessages,
  SELECTION_HEADING_MAX,
  SELECTION_TEXT_MAX,
  type AreaAnchor,
  type BlockRole,
  type HostMessage,
  type MarkLook,
  type PageAnchor,
  type PageBlock,
  type PageBox,
  type PageMark,
  type PageMessage,
  type PagePick,
  type PageSelection,
  type SelectionPlace,
} from "./messages.js";
export { findText, PAGE_EDGE, PageText, textAnchor, type Span, type TextAnchor } from "./anchor.js";
export type { BlockAnchor } from "./block-anchor.js";
