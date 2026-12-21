// The kit's stand-in for upstream `src/shared/integrations.ts`, the catalog of Infinitary's integrations.
// The kit knows none, so every `sign_in` passes as given: the app that starts one checks its name.

export const integrationSignIn = (signIn: string): string => signIn;

export const isIntegrationSignIn = (_signIn: string): boolean => true;
