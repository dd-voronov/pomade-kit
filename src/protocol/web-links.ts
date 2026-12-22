// pomade-kit/protocol — `tabs.openLink`'s address rule (pomade:T-394), applied by Pomade and the fake host alike.

/** The schemes `tabs.openLink` opens: web addresses only. */
export const WEB_LINK_SCHEMES: readonly string[] = ["http:", "https:"];

/** Check a `tabs.openLink` address: an absolute `http:` or `https:` URL. Returns it normalized as the URL
 *  standard writes it (`https://example.com/a%20b`), or what is wrong. A `file:`, `javascript:`, `mailto:`
 *  or any other scheme is refused, and so is text that is no URL at all. */
export function checkWebLink(raw: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof raw !== "string" || raw.trim() === "") return { ok: false, message: '"url" must be a non-empty string' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: `"url" is not an absolute address: ${JSON.stringify(raw)}` };
  }
  if (!WEB_LINK_SCHEMES.includes(url.protocol)) {
    return { ok: false, message: `"url" must be an http or https address, not ${url.protocol}` };
  }
  return { ok: true, value: url.href };
}
