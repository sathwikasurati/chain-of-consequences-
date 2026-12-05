// "The Chocolate Chain": a deterministic state machine for the educational mini-game.
// Browser-local only. It never touches wallets, the API or the blockchain.

export type Phase =
  | "connected" // Stage 1: everything is connected
  | "promise" // Stage 2: about to lock the reward
  | "funded" // Stage 3: rewards locked, problem about to be reported
  | "problemReported" // Stage 4: Mia's promise active, helper fixes wrappers
  | "repaired" // Stage 5: inspector checks the work
  | "rewardReleased" // Stage 6: Robin paid, signal travels to Sam
  | "chainActivated"; // Finished: Sam's promise active

export const PHASES: Phase[] = ["connected", "promise", "funded", "problemReported", "repaired", "rewardReleased", "chainActivated"];

export type GameState = {
  phase: Phase;
  miaBox: { coins: number; locked: boolean };
  samBox: { coins: number; locked: boolean };
  miaPromise: "none" | "waiting" | "active" | "fulfilled";
  samPromise: "none" | "waiting" | "active";
  wrappers: ("ok" | "damaged" | "fixed")[];
  robinCoins: number;
  approved: boolean;
  message: string | null;
};

export type GameAction =
  | { type: "CONTINUE" }
  | { type: "LOCK_REWARD" }
  | { type: "REPORT_PROBLEM" }
  | { type: "FIX_ONE"; index: number }
  | { type: "FIX_ALL" }
  | { type: "APPROVE" }
  | { type: "ACTIVATE_CHAIN" }
  | { type: "RESET" };

export const MIA_REWARD = 10;
export const SAM_REWARD = 6;

export const initialGame: GameState = {
  phase: "connected",
  miaBox: { coins: 0, locked: false },
  samBox: { coins: 0, locked: false },
  miaPromise: "none",
  samPromise: "none",
  wrappers: ["ok", "ok", "ok"],
  robinCoins: 0,
  approved: false,
  message: null,
};

const refuse = (s: GameState, message: string): GameState => ({ ...s, message });

export function gameReducer(s: GameState, a: GameAction): GameState {
  switch (a.type) {
    case "RESET":
      return initialGame;
    case "CONTINUE":
      if (s.phase !== "connected") return refuse(s, "That step is already done.");
      return { ...s, phase: "promise", message: null };
    case "LOCK_REWARD":
      if (s.phase !== "promise") return refuse(s, s.miaBox.locked ? "The rewards are already locked." : "First see how everything is connected.");
      return {
        ...s, phase: "funded", message: null,
        miaBox: { coins: MIA_REWARD, locked: true }, samBox: { coins: SAM_REWARD, locked: true },
        miaPromise: "waiting", samPromise: "waiting",
      };
    case "REPORT_PROBLEM":
      if (s.phase !== "funded") return refuse(s, s.phase === "promise" || s.phase === "connected" ? "Lock the rewards before the problem happens." : "The problem has already been reported.");
      return { ...s, phase: "problemReported", wrappers: ["damaged", "damaged", "damaged"], miaPromise: "active", message: null };
    case "FIX_ONE": {
      if (s.phase !== "problemReported") return refuse(s, "There is nothing to fix right now.");
      if (a.index < 0 || a.index >= s.wrappers.length || s.wrappers[a.index] !== "damaged") return s;
      const wrappers = s.wrappers.map((w, i) => (i === a.index ? "fixed" : w));
      const done = wrappers.every((w) => w === "fixed");
      return { ...s, wrappers, phase: done ? "repaired" : s.phase, message: null };
    }
    case "FIX_ALL":
      if (s.phase !== "problemReported") return refuse(s, "There is nothing to fix right now.");
      return { ...s, wrappers: s.wrappers.map(() => "fixed"), phase: "repaired", message: null };
    case "APPROVE":
      if (s.approved) return refuse(s, "The reward has already been collected. It cannot be collected twice.");
      if (s.phase !== "repaired") return refuse(s, "The inspector can only approve after the chocolates are fixed.");
      return {
        ...s, phase: "rewardReleased", approved: true, message: null,
        robinCoins: s.robinCoins + s.miaBox.coins, miaBox: { coins: 0, locked: false }, miaPromise: "fulfilled",
      };
    case "ACTIVATE_CHAIN":
      if (s.phase !== "rewardReleased") return refuse(s, "Sam's promise waits for Mia's promise to be fulfilled.");
      // Sam's own reward stays locked: Sam's promise is now active, not paid.
      return { ...s, phase: "chainActivated", samPromise: "active", message: null };
  }
}

/** The six story stages shown to the player. */
export function stageOf(phase: Phase): number {
  return { connected: 1, promise: 2, funded: 3, problemReported: 4, repaired: 5, rewardReleased: 6, chainActivated: 6 }[phase];
}
