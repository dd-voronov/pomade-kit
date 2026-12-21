// The kit's stand-in for upstream `src/shared/cardBodyMarkup.ts`, which draws a body as Infinitary's
// window does. The kit draws none: the body is measured as written.

export const cardBodyMarkup = (body: string, _marks: readonly number[] = []): { html: string } => ({ html: body });
