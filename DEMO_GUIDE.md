# Demo guide

A presentation script for Team Latent Space: about 8 minutes, four speakers. Every on-chain step in the demo sends a real transaction to the local blockchain. Only the upstream release and the pull request reference are simulated, and the UI labels them as such.

## Before you present (10 minutes ahead)

1. Start the stack: `.\start-local.ps1` (or `npm run start:local`). Wait for `Web app starting at http://localhost:3000`.
2. Open http://localhost:3000/demo. Open **Developer tools (local chain only)**, choose **Reset local demo** and confirm. Every step should show "Waiting", with step 1 ready.
3. Open a second tab on http://localhost:3000/ecosystem. It is useful to show the graph react.
4. Zoom the browser to 110 to 125 percent for the projector.
5. Backup plan: if anything fails, **Reset local demo** and start the steps again. Each run takes under a minute.

## Script

### 1. Bhavishya: the problem (about 1.5 minutes), on the landing page `/`

- "Open-source projects depend on each other. When a library ships a critical security fix, every project that uses it must migrate, but nobody coordinates who does the work or who pays for it."
- Point at the headline: **When one project changes, the ecosystem responds.**
- Scroll to **Learn by Playing** and play **The Chocolate Chain** quickly:
  - Continue;
  - Lock the Reward;
  - Report the Problem;
  - Fix the Chocolates;
  - Approve the Fix.
- "Alex's chocolates are Library A. Mia's shop is Project B, and she promised 10 coins to whoever fixes the wrappers. Robin fixes them, the inspector approves, and the coins are released. That success makes Sam's own, separately funded promise active."
- Press **See How This Relates to Blockchain** and show the comparison table.

### 2. Sathwika: commitments and escrow (about 2 minutes), at `/demo`, steps 1 to 3

- "Here is the same idea on a real blockchain. Project B writes a conditional commitment: WHEN Library A publishes a critical release, IF Project B's maintainer approves a migration, THEN pay 100 test tokens."
- **Step 1: Run step.** Point at the "Demo identity" label, then the confirmed transaction hash.
- **Step 2: Run step.** "Two real transactions: a token allowance, then the deposit. The contract now holds 100 tCOC. Look at Live on-chain state."
- **Step 3: Run step.** "Project C creates and funds its own commitment of 60 tCOC. It depends on Project B's commitment being executed. It is separate money, not a share of B's."

### 3. Deepthi: the event and the work (about 2 minutes), steps 4 and 5

- **Step 4: Run step.** "Library A publishes a critical release. This release is simulated, but the event adapter then submits it on-chain with its own key, and the contract activates Project B's commitment. Only matching, funded commitments react."
- Show the **Chain reaction** graph on the demo page (or the **Ecosystem** tab): a signal travels from Library A to Project B.
- **Step 5: Run step.** "A contributor submits a migration. The pull request reference `SIM-PR-…` is simulated and labelled so."
- Scroll to the **Try an invalid action** panel. Press **Project C maintainer approves Project B's bounty**: "Rejected twice, by the API and by the contract. Being a maintainer somewhere is not enough." Press **Replay Library A's event**: "Rejected. The same release cannot be recorded twice."

### 4. Yasaswini: approval, payment and the chain reaction (about 2.5 minutes), steps 6 and 7, then Activity

- **Step 6: Run step.** "Project B's maintainer approves on-chain. The contract checks that she is this commitment's maintainer and binds the payment to the contributor's address."
- **Step 7: Run step.** "One transaction: the contract checks state, approval and deadline, pays the contributor 100 tCOC, emits CommitmentExecuted, and activates Project C's commitment."
- Wait for the green **The chain reaction is complete** message. Success is shown only after the transaction is confirmed.
- Press **Execute Project B's commitment again**: "Rejected. A commitment can pay only once."
- Press **See the full execution history**. On `/activity`, walk down the on-chain events with their transaction hashes and blocks: created, funded, event recorded, activated, approved, executed, dependent activated.
- Close: "Every security control you saw is tested. Our validation report lists the real test and scan results, and what is still needed before a public deployment."

## Questions you may get

| Question | Short answer |
| --- | --- |
| Is the payment real? | Real on a local blockchain, with a test token that has no value. No mainnet, no real funds. |
| Who decides the event happened? | A registered event adapter. It is a trusted role and the main residual risk; it can activate but never pay. See THREAT_MODEL.md. |
| What stops a maintainer paying a friend? | Nothing technical beyond public, attributable on-chain approval and the self-approval and member checks. Maintainers are trusted. |
| Why not put everything on-chain? | Text is expensive and public. We store it off-chain and bind it with hashes (`metadataHash`, `submissionHash`). |
| What if nobody does the work? | After the deadline the funder can refund the escrow. |
