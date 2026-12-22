import { describe, expect, it } from "vitest";

import { checkWebLink, METHOD_CAPABILITY } from "./index.js";

describe("checkWebLink", () => {
  it.each([
    ["https://example.com", "https://example.com/"],
    ["http://example.com/a?b=1#c", "http://example.com/a?b=1#c"],
    ["HTTPS://Example.COM/Path", "https://example.com/Path"],
    ["https://example.com/a b", "https://example.com/a%20b"],
    ["http://localhost:5173/board", "http://localhost:5173/board"],
    ["http://127.0.0.1:8080", "http://127.0.0.1:8080/"],
    ["https://user@example.com/x", "https://user@example.com/x"],
    ["https://пример.рф/", "https://xn--e1afmkfd.xn--p1ai/"],
    ["  https://example.com/  ", "https://example.com/"],
    ["https:example.com", "https://example.com/"],
  ])("opens %j as %j", (raw, href) => {
    expect(checkWebLink(raw)).toEqual({ ok: true, value: href });
  });

  it.each([
    ["file:///etc/hosts", "file:"],
    ["javascript:alert(1)", "javascript:"],
    ["JavaScript:alert(1)", "javascript:"],
    ["mailto:user@example.com", "mailto:"],
    ["data:text/html,<b>x</b>", "data:"],
    ["ftp://example.com/f", "ftp:"],
    ["vscode://file/x", "vscode:"],
    ["pomade-app://hello/", "pomade-app:"],
    ["about:blank", "about:"],
    ["view-source:https://example.com", "view-source:"],
  ])("refuses %j: scheme %s", (raw, scheme) => {
    const r = checkWebLink(raw);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain(scheme);
  });

  it.each([
    [undefined, "non-empty string"],
    [null, "non-empty string"],
    [42, "non-empty string"],
    [{ href: "https://example.com" }, "non-empty string"],
    ["", "non-empty string"],
    ["   ", "non-empty string"],
    ["example.com", "not an absolute address"],
    ["/Projects/alpha/page.html", "not an absolute address"],
    ["https://", "not an absolute address"],
    ["http://exa mple.com", "not an absolute address"],
  ])("refuses %j: %s", (raw, problem) => {
    const r = checkWebLink(raw);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.message).toContain(problem);
  });

  it("needs tabs.open", () => {
    expect(METHOD_CAPABILITY["tabs.openLink"]).toBe("tabs.open");
  });
});
