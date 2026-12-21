import { type TUnsafe, Type } from "typebox";

/**
 * A parameter that takes one of a fixed set of words, written as one string
 * with an `enum` rather than a union of literals. Both validate the same
 * values; the union spells `{"type":"string","const":...}` once per value in
 * the schema every model reads on every request, which is most of what a
 * choice costs there (contract v4.59, the fixed-context trim).
 */
export function stringEnum<const T extends readonly string[]>(
  values: T,
  options?: { description?: string },
): StringEnum<T[number]> {
  return Type.Unsafe<T[number]>({
    type: "string",
    enum: [...values],
    ...(options?.description !== undefined ? { description: options.description } : {}),
  }) as StringEnum<T[number]>;
}

/** The schema `stringEnum` writes: its value type for typebox, its keywords for a reader of the schema. */
export type StringEnum<V extends string> = TUnsafe<V> & {
  type: "string";
  enum: V[];
  description?: string;
};
