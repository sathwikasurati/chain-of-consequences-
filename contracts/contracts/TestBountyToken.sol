// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TestBountyToken
/// @notice Valueless test asset for local and testnet demonstrations only.
///         The full supply is minted once at deployment. There is no further minting,
///         no sale and no trading functionality.
contract TestBountyToken is ERC20 {
    constructor(address holder, uint256 supply) ERC20("CoC Test Bounty Token", "tCOC") {
        _mint(holder, supply);
    }
}
