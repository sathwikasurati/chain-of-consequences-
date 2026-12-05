import { describe, expect, it } from "vitest";
import { gameReducer, initialGame, MIA_REWARD, SAM_REWARD, type GameAction, type GameState } from "@/lib/shared/chocolateGame";

const play = (...actions: GameAction[]) => actions.reduce<GameState>((s, a) => gameReducer(s, a), initialGame);

describe("Chocolate Chain state machine", () => {
  it("plays the six stages in order", () => {
    const s = play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "REPORT_PROBLEM" }, { type: "FIX_ALL" }, { type: "APPROVE" }, { type: "ACTIVATE_CHAIN" });
    expect(s.phase).toBe("chainActivated");
    expect(s.robinCoins).toBe(MIA_REWARD);
    expect(s.miaBox.coins).toBe(0);
    expect(s.samPromise).toBe("active");
    // Sam's own reward stays locked: his promise is active, not paid.
    expect(s.samBox).toEqual({ coins: SAM_REWARD, locked: true });
  });

  it("refuses steps in the wrong order", () => {
    expect(play({ type: "LOCK_REWARD" }).phase).toBe("connected");
    expect(play({ type: "CONTINUE" }, { type: "REPORT_PROBLEM" }).phase).toBe("promise");
    expect(play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "FIX_ALL" }).phase).toBe("funded");
    expect(play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "ACTIVATE_CHAIN" }).samPromise).toBe("waiting");
  });

  it("never releases the reward before approval", () => {
    const s = play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "REPORT_PROBLEM" }, { type: "APPROVE" });
    expect(s.robinCoins).toBe(0);
    expect(s.miaBox.locked).toBe(true);
    expect(s.message).toMatch(/after the chocolates are fixed/);
  });

  it("requires every wrapper to be fixed (click or drag)", () => {
    let s = play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "REPORT_PROBLEM" }, { type: "FIX_ONE", index: 0 }, { type: "FIX_ONE", index: 1 });
    expect(s.phase).toBe("problemReported");
    expect(gameReducer(s, { type: "FIX_ONE", index: 9 })).toBe(s);
    expect(gameReducer(s, { type: "FIX_ONE", index: 0 })).toBe(s);
    s = gameReducer(s, { type: "FIX_ONE", index: 2 });
    expect(s.phase).toBe("repaired");
    expect(gameReducer(s, { type: "FIX_ONE", index: 0 }).message).toMatch(/nothing to fix/);
  });

  it("prevents collecting the reward twice", () => {
    const s = play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "REPORT_PROBLEM" }, { type: "FIX_ALL" }, { type: "APPROVE" }, { type: "APPROVE" });
    expect(s.robinCoins).toBe(MIA_REWARD);
    expect(s.message).toMatch(/cannot be collected twice/);
  });

  it("resets to the initial state", () => {
    const s = play({ type: "CONTINUE" }, { type: "LOCK_REWARD" }, { type: "RESET" });
    expect(s).toEqual(initialGame);
  });
});
