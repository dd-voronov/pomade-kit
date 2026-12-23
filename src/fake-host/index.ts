// pomade-kit/fake-host — the Host API in memory, for standalone development and app tests.

export {
  createFakeHost,
  DEFAULT_IGNORE,
  FakeHost,
  WORKSPACE_SCOPE,
  type FakeAppTab,
  type FakeAppTabChange,
  type FakeBadge,
  type FakeOpenedOverlay,
  type FakeShownPanel,
  type FakeOpenedScreen,
  type FakePublishedEvent,
  type FakeHostOptions,
  type FrameOptions,
  type FakeProject,
  type FrameConnection,
  type FakeApi,
  type FakeApp,
  type FakeOpenedPage,
  type CallApiOptions,
} from "./fake-host.js";
export type { FakeGroup, FakeOpenedLink, FakeOpenedTab, FakePickRequest, FakeReveal, FakeWebLinksOpenIn, FakeWriteFailure } from "./data.js";
export type { FakeBrowserControl, FakeBrowserOptions, FakeBrowserPage, FakeBrowsers, FakeBrowserTab } from "./browsers.js";
export type { FakeGitReveal } from "./git.js";
export { DEFAULT_FAKE_ROSTER, type FakeAgentTabSeed, type FakeOpenedAgentTab, type FakeSentAgentText, type FakeSession } from "./agent-tabs.js";
export {
  createTestProvider,
  type TestProvider,
  type TestProviderOptions,
  type TestProviderReports,
  type TestProviderSessionIds,
} from "./agent-provider.js";
export { mountApp, type MountedApp, type MountOptions } from "./mount.js";
