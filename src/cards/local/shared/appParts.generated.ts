// The kit's stand-in for upstream `src/shared/appParts.generated.json`: the names of the parts a body may
// call for, without their code, which the app's own view draws. ported.test.ts holds the names equal.

type AppPart = { readonly style: string; readonly script: string };

const NAMES = ["map", "stage"] as const;

export default Object.fromEntries(NAMES.map((name) => [name, { style: "", script: "" }])) as Readonly<Record<string, AppPart>>;
