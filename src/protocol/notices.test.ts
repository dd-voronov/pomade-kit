import { describe, expect, it } from "vitest";
import { checkNotice, checkWithdrawNotice, noticeActionCapability, parseQueuedNotice, parseQueueFile, queuedNoticeFileName, sameNoticeContent } from "./notices.js";

describe("checkNotice", () => {
  it("trims the title, drops an empty body and unknown keys", () => {
    expect(checkNotice({ title: "  Run failed  ", body: "", extra: 1 })).toEqual({ ok: true, value: { title: "Run failed" } });
  });

  it.each([
    [{}, '"title"'],
    [{ title: "   " }, '"title"'],
    [{ title: "a\nb" }, "one line"],
    [{ title: "x".repeat(201) }, "200"],
    [{ title: "x", body: 3 }, '"body"'],
    [{ title: "x", body: "y".repeat(2001) }, "2000"],
    [{ title: "x", action: "open" }, '"action"'],
    [{ title: "x", action: { kind: "run" } }, '"action.kind"'],
    [{ title: "x", action: { kind: "openFile", path: "" } }, "must name a file"],
    [{ title: "x", action: { kind: "openTerminal", cwd: "", command: "a\nb" } }, "one non-empty line"],
    [{ title: "x", action: { kind: "openTerminal", cwd: "", title: " " } }, '"action.title"'],
    [{ title: "x", action: { kind: "openApp", route: 3 } }, '"action.route"'],
    [{ title: "x", action: { kind: "openApp", projectId: 3 } }, '"action.projectId"'],
    [{ title: "x", action: { kind: "openAttached" } }, '"action.session" must be an object'],
    [{ title: "x", action: { kind: "openAttached", session: { app: "Bad", session: "s" } } }, '"action.session.app"'],
    [{ title: "x", action: { kind: "openAttached", session: { app: "runner", session: "a b" } } }, '"action.session.session"'],
    [{ title: "x", action: { kind: "openAttached", session: { app: "runner", session: "s" }, title: " " } }, '"action.title"'],
    [{ title: "x", action: { kind: "openAttached", session: { app: "runner", session: "s" }, projectId: 1 } }, '"action.projectId"'],
    [{ title: "x", key: "" }, '"key"'],
    [{ title: "x", key: 7 }, '"key"'],
    [{ title: "x", key: null }, '"key"'],
    [{ title: "x", key: "k".repeat(201) }, "200"],
    [null, "params"],
  ])("refuses %j", (params, message) => {
    const r = checkNotice(params);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe("invalid-params");
      expect(r.error.message).toContain(message);
    }
  });

  it("normalizes action paths by the workspace rule", () => {
    expect(checkNotice({ title: "x", action: { kind: "openFile", path: "a/./b/../c.md", projectId: "p" } })).toEqual({
      ok: true,
      value: { title: "x", action: { kind: "openFile", path: "a/c.md", projectId: "p" } },
    });
    expect(checkNotice({ title: "x", action: { kind: "openTerminal", command: "npm test", title: " Tests " } })).toEqual({
      ok: true,
      value: { title: "x", action: { kind: "openTerminal", cwd: "", command: "npm test", title: "Tests" } },
    });
    expect(
      checkNotice({ title: "x", action: { kind: "openAttached", session: { app: "runner", session: "run:7", extra: 1 }, title: " Nightly ", projectId: "p" } }),
    ).toEqual({ ok: true, value: { title: "x", action: { kind: "openAttached", session: { app: "runner", session: "run:7" }, title: "Nightly", projectId: "p" } } });
    expect(checkNotice({ title: "x", action: { kind: "openApp" } })).toEqual({ ok: true, value: { title: "x", action: { kind: "openApp", route: "" } } });
    expect(checkNotice({ title: "x", action: { kind: "openFile", path: "/etc/hosts" } })).toMatchObject({ ok: false, error: { code: "outside-workspace" } });
    expect(checkNotice({ title: "x", action: { kind: "openFile", path: ".pomade/workspace.json" } })).toMatchObject({
      ok: false,
      error: { code: "capability-denied" },
    });
  });

  it("opening a file, a terminal or an attached terminal needs tabs.open; the app's own tab needs nothing", () => {
    expect(noticeActionCapability({ kind: "openFile", path: "a" })).toBe("tabs.open");
    expect(noticeActionCapability({ kind: "openTerminal", cwd: "" })).toBe("tabs.open");
    expect(noticeActionCapability({ kind: "openAttached", session: { app: "runner", session: "s" } })).toBe("tabs.open");
    expect(noticeActionCapability({ kind: "openApp", route: "" })).toBeNull();
    expect(noticeActionCapability({ kind: "openPage", page: { screen: {} } })).toBeNull();
    expect(noticeActionCapability(undefined)).toBeNull();
  });
});

describe("a notice that opens a page", () => {
  const action = (page: unknown) => {
    const r = checkNotice({ title: "x", action: { kind: "openPage", page, projectId: "p9" } });
    return r.ok ? r.value.action : r.error;
  };
  it("carries a keyed tab or a screen, normalized; it opens in front, so background goes", () => {
    expect(action({ tab: { key: "s1", title: " Session ", projectId: "p1", background: true } })).toStrictEqual({
      kind: "openPage",
      page: { tab: { route: "", key: "s1", title: "Session", projectId: "p1" } },
    });
    expect(action({ screen: { screen: "bridge", key: "g1" } })).toStrictEqual({ kind: "openPage", page: { screen: { screen: "bridge", key: "g1" } } });
  });
  it("refuses a page that is none", () => {
    expect(action(undefined)).toEqual({ code: "invalid-params", message: '"action.page": a page must be an object' });
    expect(action({ tab: {}, screen: {} })).toEqual({ code: "invalid-params", message: '"action.page": a page must have exactly one of "tab" and "screen"' });
    expect(action({ tab: { key: "/" } })).toMatchObject({ code: "invalid-params" });
  });
});

describe("notice keys", () => {
  it("a key is kept as given, on a post and on a withdrawal", () => {
    expect(checkNotice({ title: "x", key: " card/7 " })).toEqual({ ok: true, value: { title: "x", key: " card/7 " } });
    expect(checkWithdrawNotice({ key: "k".repeat(200), extra: 1 })).toEqual({ ok: true, value: { key: "k".repeat(200) } });
  });

  it.each([undefined, null, "card-7", {}, { key: "" }, { key: 7 }, { key: "k".repeat(201) }])("refuses to withdraw %j", (params) => {
    expect(checkWithdrawNotice(params)).toMatchObject({ ok: false, error: { code: "invalid-params" } });
  });

  it("the same content is the same title, body and action, whatever the order of its fields", () => {
    const a = { title: "x", body: "y", action: { kind: "openAttached", session: { app: "runner", session: "s" }, title: "T", projectId: "p" } } as const;
    expect(sameNoticeContent(a, { ...a, action: { projectId: "p", title: "T", session: { session: "s", app: "runner" }, kind: "openAttached" } })).toBe(true);
    expect(sameNoticeContent({ title: "x" }, { title: "x", key: "k" })).toBe(true);
    expect(sameNoticeContent(a, { ...a, title: "z" })).toBe(false);
    expect(sameNoticeContent(a, { title: "x", action: a.action })).toBe(false);
    expect(sameNoticeContent(a, { title: "x", body: "y" })).toBe(false);
    expect(sameNoticeContent(a, { ...a, action: { ...a.action, session: { app: "runner", session: "other" } } })).toBe(false);
    expect(sameNoticeContent({ title: "x", action: { kind: "openApp", route: "a" } }, { title: "x", action: { kind: "openApp", route: "a", projectId: "p" } })).toBe(false);
  });
});

describe("queued notices", () => {
  it("a file with \"withdraw\" is a withdrawal; any other is a notice", () => {
    const by = { source: "pomade-crew", postedAt: "2026-11-10T08:30:00Z" };
    expect(parseQueueFile({ withdraw: "card-7", ...by, tabId: "t1" })).toEqual({
      ok: true,
      withdrawal: { withdraw: "card-7", source: "pomade-crew", postedAt: "2026-11-10T08:30:00.000Z" },
    });
    expect(parseQueueFile({ title: "x", key: "card-7", ...by })).toEqual({
      ok: true,
      notice: { title: "x", key: "card-7", source: "pomade-crew", postedAt: "2026-11-10T08:30:00.000Z" },
    });
    expect(parseQueueFile({ withdraw: "", ...by })).toMatchObject({ ok: false, message: expect.stringContaining('"withdraw"') });
    expect(parseQueueFile({ withdraw: "card-7", ...by, source: "Crew" })).toMatchObject({ ok: false });
    expect(parseQueueFile({ withdraw: "card-7", ...by, postedAt: "later" })).toMatchObject({ ok: false });
    expect(parseQueueFile([1])).toMatchObject({ ok: false });
  });

  it("parses a valid file; refuses a bad source, date or notice", () => {
    expect(parseQueuedNotice({ title: "x", source: "pomade-git", postedAt: "2026-11-10T08:30:00Z" })).toEqual({
      ok: true,
      notice: { title: "x", source: "pomade-git", postedAt: "2026-11-10T08:30:00.000Z" },
    });
    expect(parseQueuedNotice({ title: "x", source: "Git", postedAt: "2026-11-10T08:30:00Z" })).toMatchObject({ ok: false });
    expect(parseQueuedNotice({ title: "x", source: "pomade-git", postedAt: "yesterday" })).toMatchObject({ ok: false });
    expect(parseQueuedNotice({ title: "", source: "pomade-git", postedAt: "2026-11-10T08:30:00Z" })).toMatchObject({ ok: false });
    expect(parseQueuedNotice([1])).toMatchObject({ ok: false });
  });

  it("keeps a command's tab; drops a malformed one", () => {
    const base = { title: "x", source: "pomade-git", postedAt: "2026-11-10T08:30:00Z" };
    expect(parseQueuedNotice({ ...base, tabId: "t1", projectId: "p1" })).toEqual({
      ok: true,
      notice: { title: "x", source: "pomade-git", postedAt: "2026-11-10T08:30:00.000Z", tabId: "t1", projectId: "p1" },
    });
    expect(parseQueuedNotice({ ...base, projectId: "p1" })).toEqual({
      ok: true,
      notice: { title: "x", source: "pomade-git", postedAt: "2026-11-10T08:30:00.000Z" },
    });
  });

  it("file names sort by time", () => {
    const a = queuedNoticeFileName(new Date(999), "z");
    const b = queuedNoticeFileName(new Date(1000), "a");
    expect(a < b).toBe(true);
    expect(b).toBe("000000000001000-a.json");
  });
});
