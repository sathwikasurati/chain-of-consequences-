// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IRegistry {
    function execute(uint256 id) external;
    function refund(uint256 id) external;
}

/// @dev TEST ONLY. A malicious token that tries to re-enter the registry during transfers.
contract ReentrantToken is ERC20 {
    address public target;
    uint256 public attackId;
    bool public attackRefund;
    bool public attempted;
    bool public reentrySucceeded;

    constructor(address holder, uint256 supply) ERC20("Reentrant", "RE") {
        _mint(holder, supply);
    }

    function arm(address target_, uint256 id, bool useRefund) external {
        target = target_;
        attackId = id;
        attackRefund = useRefund;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (target != address(0) && from == target && !attempted) {
            attempted = true;
            try IRegistry(target).execute(attackId) {
                reentrySucceeded = true;
            } catch {}
            if (attackRefund) {
                try IRegistry(target).refund(attackId) {
                    reentrySucceeded = true;
                } catch {}
            }
        }
    }
}

/// @dev TEST ONLY. Transfers 1% less than requested to prove fee-on-transfer tokens are rejected.
contract FeeToken is ERC20 {
    constructor(address holder, uint256 supply) ERC20("Fee", "FEE") {
        _mint(holder, supply);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = value / 100;
            super._update(from, address(0xdead), fee);
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
}
