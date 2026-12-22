// Hosts of the page script of pomade-kit/page-comments for the specs: they inject it and keep what it says.

import { expect, type Page } from "@playwright/test";
import {
  PAGE_COMMENTS_NEXT,
  pageCommentsCall,
  pageCommentsScript,
  readPageMessages,
  type HostMessage,
  type MarkLook,
  type PageAnchor,
  type PageMessage,
  type PageSelection,
} from "../../src/page-comments/index.js";

type Of<T extends PageMessage["type"]> = Extract<PageMessage, { type: T }>;

/** What a host keeps: the messages it got, and the marks it asked for. */
export class Host {
  readonly got: PageMessage[] = [];
  constructor(private readonly tell: (message: HostMessage) => Promise<unknown>) {}

  all<T extends PageMessage["type"]>(type: T): Of<T>[] {
    return this.got.filter((message): message is Of<T> => message.type === type);
  }
  send(message: HostMessage): Promise<unknown> {
    return this.tell(message);
  }
  mark(marks: Record<string, PageAnchor>, look: MarkLook = "comment"): Promise<unknown> {
    return this.send({ type: "marks", marks: Object.entries(marks).map(([id, anchor]) => ({ id, anchor, look })) });
  }
  get selection(): PageSelection | null | undefined {
    return this.all("selection").at(-1)?.selection;
  }
  /** Which marks were found, by the last word of the page. */
  get found(): Record<string, boolean> {
    return Object.fromEntries((this.all("marks").at(-1)?.marks ?? []).map(({ id, found }) => [id, found]));
  }
}

/** Pomade's way: an isolated world, code run in it, and a long wait for the next messages. */
export async function inject(page: Page): Promise<Host & { run: (code: string) => Promise<unknown> }> {
  const session = await page.context().newCDPSession(page);
  const { frameTree } = await session.send("Page.getFrameTree");
  const { executionContextId: contextId } = await session.send("Page.createIsolatedWorld", {
    frameId: frameTree.frame.id,
    worldName: "pomade",
  });
  const run = async (expression: string): Promise<unknown> => {
    const { result, exceptionDetails } = await session.send("Runtime.evaluate", {
      contextId,
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value as unknown;
  };
  const host = Object.assign(new Host((message) => run(pageCommentsCall(message))), { run });
  await run(pageCommentsScript({ host: "pull" }));
  void (async () => {
    for (;;) {
      const next = await run(PAGE_COMMENTS_NEXT).catch(() => null); // the page is gone
      if (next === null) return;
      host.got.push(...readPageMessages(next));
    }
  })();
  await expect.poll(() => host.all("ready").length).toBe(1);
  return host;
}

/** Loads a page as a reload does: a new document, with nothing left of the one before. */
export async function load(page: Page, html: string): Promise<void> {
  await page.route("http://localhost:4320/report", (route) => route.fulfill({ contentType: "text/html", body: html }));
  await page.goto("http://localhost:4320/report");
}

/** A screenshot into `PAGE_COMMENTS_SHOTS`, when it names a folder. */
export async function shot(page: Page, name: string): Promise<void> {
  if (process.env.PAGE_COMMENTS_SHOTS) await page.screenshot({ path: `${process.env.PAGE_COMMENTS_SHOTS}/${name}.png` });
}
