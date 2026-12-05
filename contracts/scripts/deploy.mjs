#!/usr/bin/env node
// Deploys TestBountyToken + CommitmentRegistry and registers the three demo projects.
//
//   Local:   node scripts/deploy.mjs                (uses RPC_URL + COC_DEV_MNEMONIC)
//   Sepolia: node scripts/deploy.mjs --network sepolia
//            requires SEPOLIA_RPC_URL, SEPOLIA_DEPLOYER_PRIVATE_KEY, SEPOLIA_EVENT_ADAPTER_ADDRESS,
//            PROJECT_LIBRARY_A_OWNER, PROJECT_B_OWNER, PROJECT_C_OWNER (addresses only).
//
// Writes deployments/<chainId>.json (addresses and public metadata only, never keys).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  createPublicClient, createWalletClient, http, keccak256, stringToHex, parseUnits, getAddress, defineChain,
} from "viem";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";

const here = import.meta.dirname;
const root = resolve(here, "..", "..");
const artifact = (file, name) =>
  JSON.parse(readFileSync(resolve(here, "..", "artifacts", "contracts", file, `${name}.json`), "utf8"));

const networkArg = process.argv.includes("--network") ? process.argv[process.argv.indexOf("--network") + 1] : "local";
const PROJECTS = ["library-a", "project-b", "project-c"];
const projectKey = (slug) => keccak256(stringToHex(`coc:project:${slug}`));

function required(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing required environment variable ${name}.`);
    process.exit(1);
  }
  return v;
}

async function main() {
  let chain, rpcUrl, deployer, adapterAddress, owners, personaAddresses = {}, distribute = [];
  const personasCfg = JSON.parse(readFileSync(resolve(root, "config", "personas.json"), "utf8"));

  if (networkArg === "local") {
    rpcUrl = process.env.RPC_URL ?? "http://127.0.0.1:8545";
    const mnemonic = required("COC_DEV_MNEMONIC");
    chain = defineChain({
      id: 31337, name: "Local Hardhat", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    });
    const acct = (i) => mnemonicToAccount(mnemonic, { addressIndex: i });
    deployer = acct(personasCfg.serviceAccounts.admin.index);
    adapterAddress = acct(personasCfg.serviceAccounts.eventAdapter.index).address;
    for (const p of personasCfg.personas) personaAddresses[p.key] = acct(p.index).address;
    owners = {
      "library-a": personaAddresses["lib-a-maintainer"],
      "project-b": personaAddresses["b-owner"],
      "project-c": personaAddresses["c-owner"],
    };
    // Test tokens for the funding projects and a small balance for contributors' own wallets.
    distribute = [
      [personaAddresses["b-owner"], "1000"],
      [personaAddresses["c-owner"], "1000"],
    ];
  } else if (networkArg === "sepolia") {
    rpcUrl = required("SEPOLIA_RPC_URL");
    chain = sepolia;
    deployer = privateKeyToAccount(required("SEPOLIA_DEPLOYER_PRIVATE_KEY"));
    adapterAddress = getAddress(required("SEPOLIA_EVENT_ADAPTER_ADDRESS"));
    owners = {
      "library-a": getAddress(required("PROJECT_LIBRARY_A_OWNER")),
      "project-b": getAddress(required("PROJECT_B_OWNER")),
      "project-c": getAddress(required("PROJECT_C_OWNER")),
    };
    distribute = [[owners["project-b"], "1000"], [owners["project-c"], "1000"]];
  } else {
    console.error(`Unknown network "${networkArg}". Use local or sepolia.`);
    process.exit(1);
  }

  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
  const wallet = createWalletClient({ account: deployer, chain, transport: http(rpcUrl) });
  const wait = async (hash) => {
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`Transaction ${hash} failed`);
    return r;
  };

  const tokenArt = artifact("TestBountyToken.sol", "TestBountyToken");
  const regArt = artifact("CommitmentRegistry.sol", "CommitmentRegistry");

  console.log(`Deploying to ${chain.name} (chain ${chain.id}) from ${deployer.address}`);
  const tokenHash = await wallet.deployContract({
    abi: tokenArt.abi, bytecode: tokenArt.bytecode, args: [deployer.address, parseUnits("1000000", 18)],
  });
  const tokenReceipt = await wait(tokenHash);
  const token = tokenReceipt.contractAddress;

  const regHash = await wallet.deployContract({ abi: regArt.abi, bytecode: regArt.bytecode, args: [token, deployer.address] });
  const regReceipt = await wait(regHash);
  const registry = regReceipt.contractAddress;
  console.log(`TestBountyToken     ${token}  (tx ${tokenHash})`);
  console.log(`CommitmentRegistry  ${registry}  (tx ${regHash}, block ${regReceipt.blockNumber})`);

  const setupTxs = [];
  for (const slug of PROJECTS) {
    const h = await wallet.writeContract({ address: registry, abi: regArt.abi, functionName: "registerProject", args: [projectKey(slug), owners[slug]] });
    await wait(h);
    setupTxs.push({ action: `registerProject(${slug})`, hash: h });
  }
  const ha = await wallet.writeContract({ address: registry, abi: regArt.abi, functionName: "setEventAdapter", args: [adapterAddress, true] });
  await wait(ha);
  setupTxs.push({ action: "setEventAdapter", hash: ha });
  for (const [to, amount] of distribute) {
    const h = await wallet.writeContract({ address: token, abi: tokenArt.abi, functionName: "transfer", args: [to, parseUnits(amount, 18)] });
    await wait(h);
    setupTxs.push({ action: `transfer ${amount} tCOC`, hash: h });
  }

  let baselineSnapshot = null;
  if (networkArg === "local") {
    // Snapshot of the clean, freshly deployed state. The development-only demo reset
    // endpoint reverts to it. Local chain only.
    baselineSnapshot = await publicClient.request({ method: "evm_snapshot", params: [] });
  }

  const out = {
    network: networkArg,
    chainId: chain.id,
    registry,
    token,
    deployBlock: Number(regReceipt.blockNumber),
    deployer: deployer.address,
    eventAdapter: adapterAddress,
    projects: Object.fromEntries(PROJECTS.map((s) => [s, { key: projectKey(s), owner: owners[s] }])),
    personas: personaAddresses,
    deploymentTxs: [{ action: "deploy TestBountyToken", hash: tokenHash }, { action: "deploy CommitmentRegistry", hash: regHash }, ...setupTxs],
    baselineSnapshot,
    deployedAt: new Date().toISOString(),
  };
  mkdirSync(resolve(root, "deployments"), { recursive: true });
  const file = resolve(root, "deployments", `${chain.id}.json`);
  writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`Wrote ${file}`);
  if (networkArg !== "local") {
    mkdirSync(resolve(root, "web", "deployments"), { recursive: true });
    const webFile = resolve(root, "web", "deployments", `${chain.id}.json`);
    writeFileSync(webFile, JSON.stringify(out, null, 2));
    console.log(`Wrote ${webFile}`);
  }
}

main().catch((e) => {
  console.error(e.shortMessage ?? e.message);
  process.exit(1);
});
