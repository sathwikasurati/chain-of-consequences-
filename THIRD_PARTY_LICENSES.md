# Third-party software

Chain of Consequences is built on the open-source packages below. Versions are those installed from the lockfiles at the time of writing. Each package's full licence text ships inside its folder in `node_modules`.

This list covers **direct** dependencies. Their transitive dependencies were installed from the npm registry and were not individually reviewed for licence compatibility; run a licence checker over `node_modules` before any redistribution.

## Runtime (web application and local stack)

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| next | 16.5.0 | MIT | Web framework (pages and API routes) |
| react, react-dom | 19.3.1 | MIT | User interface |
| viem | 2.58.10 | MIT | Ethereum client, SIWE verification, ABI encoding |
| zod | 4.6.7 | MIT | Input validation |
| @prisma/client, @prisma/adapter-pg | 7.10.1 | Apache-2.0 | Database access |
| pg | 8.23.1 | MIT | PostgreSQL driver |
| server-only | 0.0.1 | MIT | Keeps server modules out of client bundles |
| embedded-postgres | 18.7.0-beta.19 | MIT | Local PostgreSQL 18 binaries (PostgreSQL itself: PostgreSQL Licence) |

## Smart contracts

| Package | Version | Licence | Used for |
| --- | --- | --- | --- |
| @openzeppelin/contracts | 5.6.1 | MIT | ERC-20, Ownable2Step, ReentrancyGuard, SafeERC20 |
| hardhat | 3.24.0 | MIT | Compilation, local chain, tests |
| @nomicfoundation/hardhat-toolbox-viem | 5.0.7 | MIT | Hardhat plugins (viem, node:test runner, assertions) |
| Solidity compiler (solc) | 0.8.28 | GPL-3.0 | Compiler, used as a tool; it is not distributed with the app |

## Development and testing

| Package | Version | Licence |
| --- | --- | --- |
| typescript | 5.9.3 | Apache-2.0 |
| prisma (CLI) | 7.10.1 | Apache-2.0 |
| tsx | 4.23.15 | MIT |
| vitest | 5.1.2 | MIT |
| @playwright/test | 1.65.2 | Apache-2.0 |
| @axe-core/playwright | 4.14.1 | MPL-2.0 |
| @types/node, @types/pg, @types/react, @types/react-dom | various | MIT |

## Security tools used during validation (not distributed)

| Tool | Version | Licence |
| --- | --- | --- |
| Slither | 0.11.6 | AGPL-3.0 |
| Semgrep CLI (community rules) | 1.188.0 | LGPL-2.1 (rules: Semgrep Rules License) |
| Gitleaks | 8.30.1 | MIT |
| ZAP | 2.17.1 | Apache-2.0 |

## Original work

The application code, contracts, illustrations (SVG drawn in code), logo and the "Chocolate Chain" story were written for this project. No third-party images, fonts or icon sets are bundled. Text uses the system Times New Roman and sans-serif fonts.
