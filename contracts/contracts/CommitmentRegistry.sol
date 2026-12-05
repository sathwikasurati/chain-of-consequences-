// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title CommitmentRegistry
/// @notice Conditional, escrow-backed commitments between open-source projects.
///
///   WHEN  a registered event adapter records an upstream event (or a parent
///         commitment is executed),
///   IF    the commitment's own maintainer approves a specific contributor's
///         submission before the deadline,
///   THEN  the escrowed bounty is paid to that contributor, and any funded
///         dependent commitments become active.
///
/// Trust assumptions (documented in THREAT_MODEL.md):
///   * Event adapters are trusted to report real upstream events.
///   * Each commitment's maintainer is trusted to review the migration. The
///     contract does not and cannot judge code quality.
///   * The owner (administrator) registers projects and adapters but has no
///     function that can move escrowed tokens.
contract CommitmentRegistry is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    /// @dev "Expired" is not stored: it is derived from the deadline (see isExpired).
    enum Status {
        None,
        Created,
        Funded,
        Active,
        Approved,
        Executed,
        Refunded
    }

    enum Trigger {
        None,
        CriticalRelease,
        SecurityVulnerability,
        BreakingRelease,
        CommitmentExecuted
    }

    struct Commitment {
        address funder;
        uint64 deadline;
        Status status;
        Trigger trigger;
        address maintainer;
        uint64 createdAt;
        address contributor;
        uint64 activatedAt;
        bytes32 projectKey;
        bytes32 sourceProject;
        uint256 parentId;
        uint256 amount;
        bytes32 metadataHash;
        bytes32 submissionHash;
        bytes32 activationRef;
    }

    // ---------------------------------------------------------------------
    // Constants and storage
    // ---------------------------------------------------------------------

    uint256 public constant MAX_DEPENDENTS = 5;
    uint256 public constant MAX_EVENT_BATCH = 10;
    uint256 public constant MIN_DURATION = 10 minutes;
    uint256 public constant MAX_DURATION = 365 days;
    uint256 public constant MAX_AMOUNT = 1e30;

    /// @notice The single supported escrow asset (a test token in this MVP).
    IERC20 public immutable bountyToken;

    uint256 public commitmentCount;
    /// @notice Sum of all funded, not yet paid or refunded escrow.
    uint256 public totalEscrowed;

    mapping(bytes32 projectKey => address owner) public projectOwner;
    mapping(address adapter => bool allowed) public isEventAdapter;
    mapping(bytes32 eventId => bool recorded) public eventRecorded;

    mapping(uint256 id => Commitment) private _commitments;
    mapping(uint256 parentId => uint256[] childIds) private _dependents;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event ProjectRegistered(bytes32 indexed projectKey, address indexed owner);
    event EventAdapterUpdated(address indexed adapter, bool allowed);
    event CommitmentCreated(
        uint256 indexed id,
        bytes32 indexed projectKey,
        address indexed funder,
        address maintainer,
        Trigger trigger,
        bytes32 sourceProject,
        uint256 parentId,
        uint256 amount,
        uint64 deadline,
        bytes32 metadataHash
    );
    event CommitmentFunded(uint256 indexed id, address indexed funder, uint256 amount);
    event EventRecorded(bytes32 indexed eventId, bytes32 indexed sourceProject, Trigger eventType, address adapter);
    event CommitmentActivated(uint256 indexed id, bytes32 activationRef);
    event Approved(uint256 indexed id, address indexed maintainer, address indexed contributor, bytes32 submissionHash);
    event CommitmentExecuted(uint256 indexed id, address indexed contributor, uint256 amount);
    event DependentCommitmentActivated(uint256 indexed id, uint256 indexed parentId);
    event Refunded(uint256 indexed id, address indexed funder, uint256 amount);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error ZeroAddress();
    error ZeroValue();
    error UnknownCommitment(uint256 id);
    error ProjectNotRegistered(bytes32 projectKey);
    error NotProjectOwner(bytes32 projectKey);
    error NotFunder(uint256 id);
    error NotMaintainer(uint256 id);
    error NotEventAdapter();
    error InvalidStatus(uint256 id, Status current);
    error InvalidTrigger();
    error InvalidAmount();
    error InvalidDeadline();
    error DeadlinePassed(uint256 id);
    error DeadlineNotPassed(uint256 id);
    error EventAlreadyRecorded(bytes32 eventId);
    error TriggerMismatch(uint256 id);
    error UnknownParent(uint256 parentId);
    error ParentClosed(uint256 parentId);
    error ParentNotExecuted(uint256 parentId);
    error TooManyDependents(uint256 parentId);
    error BatchTooLarge();
    error SelfApproval();
    error UnsupportedTokenBehaviour();

    // ---------------------------------------------------------------------
    // Construction and administration
    // ---------------------------------------------------------------------

    constructor(IERC20 token, address initialOwner) Ownable(initialOwner) {
        if (address(token) == address(0)) revert ZeroAddress();
        bountyToken = token;
    }

    /// @notice Register (or transfer) a project identity. Does not affect existing escrow.
    function registerProject(bytes32 projectKey, address owner_) external onlyOwner {
        if (projectKey == bytes32(0)) revert ZeroValue();
        if (owner_ == address(0)) revert ZeroAddress();
        projectOwner[projectKey] = owner_;
        emit ProjectRegistered(projectKey, owner_);
    }

    function setEventAdapter(address adapter, bool allowed) external onlyOwner {
        if (adapter == address(0)) revert ZeroAddress();
        isEventAdapter[adapter] = allowed;
        emit EventAdapterUpdated(adapter, allowed);
    }

    // ---------------------------------------------------------------------
    // Commitment lifecycle
    // ---------------------------------------------------------------------

    /// @notice Create a commitment for a project the caller owns. Funds are deposited separately.
    /// @dev Dependent commitments may only reference an existing, lower ID, so cycles are impossible.
    function createCommitment(
        bytes32 projectKey,
        address maintainer,
        Trigger trigger,
        bytes32 sourceProject,
        uint256 parentId,
        uint256 amount,
        uint64 deadline,
        bytes32 metadataHash
    ) external returns (uint256 id) {
        if (projectOwner[projectKey] != msg.sender) revert NotProjectOwner(projectKey);
        if (maintainer == address(0)) revert ZeroAddress();
        if (amount == 0 || amount > MAX_AMOUNT) revert InvalidAmount();
        if (deadline < block.timestamp + MIN_DURATION || deadline > block.timestamp + MAX_DURATION) {
            revert InvalidDeadline();
        }
        if (metadataHash == bytes32(0)) revert ZeroValue();

        if (trigger == Trigger.CommitmentExecuted) {
            if (sourceProject != bytes32(0)) revert InvalidTrigger();
            if (parentId == 0 || parentId > commitmentCount) revert UnknownParent(parentId);
            Commitment storage parent = _commitments[parentId];
            if (
                parent.status == Status.Executed || parent.status == Status.Refunded
                    || block.timestamp > parent.deadline
            ) revert ParentClosed(parentId);
            if (_dependents[parentId].length >= MAX_DEPENDENTS) revert TooManyDependents(parentId);
        } else if (trigger == Trigger.None) {
            revert InvalidTrigger();
        } else {
            if (parentId != 0 || sourceProject == projectKey) revert InvalidTrigger();
            if (projectOwner[sourceProject] == address(0)) revert ProjectNotRegistered(sourceProject);
        }

        id = ++commitmentCount;
        Commitment storage c = _commitments[id];
        c.funder = msg.sender;
        c.deadline = deadline;
        c.status = Status.Created;
        c.trigger = trigger;
        c.maintainer = maintainer;
        c.createdAt = uint64(block.timestamp);
        c.projectKey = projectKey;
        c.sourceProject = sourceProject;
        c.parentId = parentId;
        c.amount = amount;
        c.metadataHash = metadataHash;

        if (trigger == Trigger.CommitmentExecuted) {
            _dependents[parentId].push(id);
        }

        emit CommitmentCreated(
            id, projectKey, msg.sender, maintainer, trigger, sourceProject, parentId, amount, deadline, metadataHash
        );
    }

    /// @notice Lock the commitment's full amount in escrow. Requires a prior ERC-20 approval.
    function fundCommitment(uint256 id) external nonReentrant {
        Commitment storage c = _get(id);
        if (msg.sender != c.funder) revert NotFunder(id);
        if (c.status != Status.Created) revert InvalidStatus(id, c.status);
        if (block.timestamp > c.deadline) revert DeadlinePassed(id);

        uint256 amount = c.amount;
        c.status = Status.Funded;
        totalEscrowed += amount;

        uint256 before = bountyToken.balanceOf(address(this));
        bountyToken.safeTransferFrom(msg.sender, address(this), amount);
        if (bountyToken.balanceOf(address(this)) - before != amount) revert UnsupportedTokenBehaviour();

        emit CommitmentFunded(id, msg.sender, amount);
    }

    /// @notice Record an upstream event once and activate the listed matching, funded commitments.
    function submitEvent(bytes32 eventId, bytes32 sourceProject, Trigger eventType, uint256[] calldata ids)
        external
    {
        if (!isEventAdapter[msg.sender]) revert NotEventAdapter();
        if (eventId == bytes32(0)) revert ZeroValue();
        if (eventType == Trigger.None || eventType == Trigger.CommitmentExecuted) revert InvalidTrigger();
        if (projectOwner[sourceProject] == address(0)) revert ProjectNotRegistered(sourceProject);
        if (eventRecorded[eventId]) revert EventAlreadyRecorded(eventId);
        if (ids.length > MAX_EVENT_BATCH) revert BatchTooLarge();

        eventRecorded[eventId] = true;
        emit EventRecorded(eventId, sourceProject, eventType, msg.sender);

        for (uint256 i = 0; i < ids.length; ++i) {
            uint256 id = ids[i];
            Commitment storage c = _get(id);
            if (c.status != Status.Funded) revert InvalidStatus(id, c.status);
            if (c.trigger != eventType || c.sourceProject != sourceProject) revert TriggerMismatch(id);
            if (block.timestamp > c.deadline) revert DeadlinePassed(id);
            _activate(c, id, eventId);
        }
    }

    /// @notice The commitment's maintainer approves one contributor's submission.
    /// @param submissionHash keccak256 of the off-chain submission record the maintainer reviewed.
    function approve(uint256 id, address contributor, bytes32 submissionHash) external {
        Commitment storage c = _get(id);
        if (msg.sender != c.maintainer) revert NotMaintainer(id);
        if (c.status != Status.Active) revert InvalidStatus(id, c.status);
        if (block.timestamp > c.deadline) revert DeadlinePassed(id);
        if (contributor == address(0)) revert ZeroAddress();
        if (contributor == c.maintainer) revert SelfApproval();
        if (submissionHash == bytes32(0)) revert ZeroValue();

        c.status = Status.Approved;
        c.contributor = contributor;
        c.submissionHash = submissionHash;
        emit Approved(id, msg.sender, contributor, submissionHash);
    }

    /// @notice Pay the approved contributor. Anyone may call; the payee is fixed by the approval.
    function execute(uint256 id) external nonReentrant {
        Commitment storage c = _get(id);
        if (c.status != Status.Approved) revert InvalidStatus(id, c.status);
        if (block.timestamp > c.deadline) revert DeadlinePassed(id);

        // Effects
        uint256 amount = c.amount;
        address payee = c.contributor;
        c.status = Status.Executed;
        totalEscrowed -= amount;
        emit CommitmentExecuted(id, payee, amount);
        _activateDependents(id);

        // Interaction
        bountyToken.safeTransfer(payee, amount);
    }

    /// @notice Activate a funded dependent commitment whose parent has executed.
    /// @dev Permissionless and idempotent in effect: a second call reverts with InvalidStatus.
    function activateDependentCommitment(uint256 id) external {
        Commitment storage c = _get(id);
        if (c.trigger != Trigger.CommitmentExecuted) revert InvalidTrigger();
        if (c.status != Status.Funded) revert InvalidStatus(id, c.status);
        if (_commitments[c.parentId].status != Status.Executed) revert ParentNotExecuted(c.parentId);
        if (block.timestamp > c.deadline) revert DeadlinePassed(id);
        _activate(c, id, bytes32(c.parentId));
        emit DependentCommitmentActivated(id, c.parentId);
    }

    /// @notice Return escrow to the funder after the deadline if the commitment was not executed.
    function refund(uint256 id) external nonReentrant {
        Commitment storage c = _get(id);
        if (msg.sender != c.funder) revert NotFunder(id);
        if (c.status != Status.Funded && c.status != Status.Active && c.status != Status.Approved) {
            revert InvalidStatus(id, c.status);
        }
        if (block.timestamp <= c.deadline) revert DeadlineNotPassed(id);

        uint256 amount = c.amount;
        c.status = Status.Refunded;
        totalEscrowed -= amount;
        emit Refunded(id, msg.sender, amount);

        bountyToken.safeTransfer(msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function getCommitment(uint256 id) external view returns (Commitment memory) {
        if (id == 0 || id > commitmentCount) revert UnknownCommitment(id);
        return _commitments[id];
    }

    function dependentsOf(uint256 parentId) external view returns (uint256[] memory) {
        return _dependents[parentId];
    }

    /// @notice True when the deadline has passed and the commitment can no longer be executed.
    function isExpired(uint256 id) external view returns (bool) {
        if (id == 0 || id > commitmentCount) revert UnknownCommitment(id);
        Commitment storage c = _commitments[id];
        return block.timestamp > c.deadline && c.status != Status.Executed && c.status != Status.Refunded;
    }

    // ---------------------------------------------------------------------
    // Internal
    // ---------------------------------------------------------------------

    function _get(uint256 id) private view returns (Commitment storage c) {
        if (id == 0 || id > commitmentCount) revert UnknownCommitment(id);
        c = _commitments[id];
    }

    function _activate(Commitment storage c, uint256 id, bytes32 ref) private {
        c.status = Status.Active;
        c.activatedAt = uint64(block.timestamp);
        c.activationRef = ref;
        emit CommitmentActivated(id, ref);
    }

    /// @dev Bounded by MAX_DEPENDENTS. Unfunded or expired children are skipped and may be
    ///      activated later through activateDependentCommitment.
    function _activateDependents(uint256 parentId) private {
        uint256[] storage children = _dependents[parentId];
        uint256 n = children.length;
        for (uint256 i = 0; i < n; ++i) {
            uint256 childId = children[i];
            Commitment storage child = _commitments[childId];
            if (child.status == Status.Funded && block.timestamp <= child.deadline) {
                _activate(child, childId, bytes32(parentId));
                emit DependentCommitmentActivated(childId, parentId);
            }
        }
    }
}
