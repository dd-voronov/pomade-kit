// The script's two ways to its host. `npm run page-comments:build` bundles it into ../script.generated.ts.

import type { HostMessage, PageMessage } from "../messages.js";
import { Comments } from "./comments.js";

type Delivery = { pomadeComments: PageMessage[] };

/** What a host that calls into the page finds there. */
interface PullHost {
  send: (message: HostMessage) => void;
  next: () => Promise<Delivery | null>;
  greet: () => void;
}

/** A host outside the page that can only call into it: it asks for the next messages and gets them once there are
 *  some. Meant for a world of its own, where the page does not see the global. */
function startPull(): void {
  const world = globalThis as { pomadeComments?: PullHost };
  if (world.pomadeComments) {
    world.pomadeComments.greet();
    return;
  }
  let queue: PageMessage[] = [];
  let asked: ((delivery: Delivery | null) => void) | null = null;
  const answer = (): void => {
    if (!asked || queue.length === 0) return;
    asked({ pomadeComments: queue });
    asked = null;
    queue = [];
  };
  const comments = new Comments((message) => {
    // Only the latest of each type counts, so a host that does not ask costs nothing.
    queue = queue.filter(({ type }) => type !== message.type && !(type === "moved" && message.type === "selection"));
    queue.push(message);
    answer();
  });
  world.pomadeComments = {
    send: (message) => {
      comments.receive(message);
      if (message.type !== "stop") return;
      asked?.(null);
      delete world.pomadeComments;
    },
    next: () => {
      asked?.({ pomadeComments: [] });
      return new Promise((resolve) => {
        asked = resolve;
        answer();
      });
    },
    greet: () => comments.greet(),
  };
}

/** A host that is the page around this frame: messages go both ways by `postMessage`. */
function startParent(): void {
  const comments = new Comments((message) => parent.postMessage({ pomadeComments: [message] }, "*"));
  const receive = (event: MessageEvent<{ pomadeComments?: HostMessage } | null>): void => {
    // Only the parent's own: the frame's scripts can make up an event, not a trusted one.
    if (!event.isTrusted || event.source !== parent) return;
    const message = event.data?.pomadeComments;
    if (!message) return;
    comments.receive(message);
    if (message.type === "stop") removeEventListener("message", receive);
  };
  addEventListener("message", receive);
}

export default function start(host: "pull" | "parent"): void {
  const run = host === "pull" ? startPull : startParent;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
}
