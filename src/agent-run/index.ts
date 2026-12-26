// pomade-kit/agent-run — an app's backend runs an agent in the app's keeper with no visible tab:
// what the session runs, following the agent's turns, how the run ended, and the keeper's reach to
// the keychain. Runs in the backend, beside `pomade-kit/node`; it needs no node-pty.

export { loginShell } from "../keeper/env.js";
export { agentEnd, answeredEnd, lastLinesEnd, NO_ANSWER_REASON, type AgentExitFacts, type AgentRunEnd, type TurnAnswer } from "./end.js";
export { checkKeychain, keychainCheckArgv, keychainVerdict, processStartedAt, type KeychainCheck, type KeychainCheckOptions } from "./keychain.js";
export { agentArgv, lookupWindow, pickSession } from "./session.js";
export {
  AGENT_EXIT_WAIT_MS,
  createAgentTurns,
  ENTER_AFTER_MS,
  EXIT_AGAIN_MS,
  NOT_STARTED_MS,
  turnTracker,
  WORKS_AGAIN_MS,
  type AgentTurns,
  type AgentTurnsOptions,
  type PersonPrompt,
  type TurnHandlers,
  type TurnTracker,
  type TurnTrackerOptions,
} from "./turns.js";
