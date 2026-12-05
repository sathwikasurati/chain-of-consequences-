-- CreateEnum
CREATE TYPE "ProjectKind" AS ENUM ('LIBRARY', 'APPLICATION');

-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('OWNER', 'MAINTAINER');

-- CreateEnum
CREATE TYPE "TriggerType" AS ENUM ('CRITICAL_RELEASE', 'SECURITY_VULNERABILITY', 'BREAKING_RELEASE', 'COMMITMENT_EXECUTED');

-- CreateEnum
CREATE TYPE "CommitmentStatus" AS ENUM ('CREATED', 'FUNDED', 'ACTIVE', 'APPROVED', 'EXECUTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TxStatus" AS ENUM ('PENDING', 'CONFIRMED', 'FAILED', 'REPLACED');

-- CreateEnum
CREATE TYPE "RepoEventSource" AS ENUM ('SIMULATED', 'WEBHOOK');

-- CreateEnum
CREATE TYPE "RepoEventStatus" AS ENUM ('RECEIVED', 'SUBMITTED', 'CONFIRMED', 'FAILED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "displayName" VARCHAR(80),
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthNonce" (
    "id" TEXT NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuthNonce_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "csrfToken" VARCHAR(64) NOT NULL,
    "userId" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Project" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(40) NOT NULL,
    "label" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "kind" "ProjectKind" NOT NULL,
    "repoUrl" VARCHAR(200),
    "onchainKey" VARCHAR(66) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectDependency" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "dependsOnId" TEXT NOT NULL,
    "versionRange" VARCHAR(40) NOT NULL,

    CONSTRAINT "ProjectDependency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMember" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL,

    CONSTRAINT "ProjectMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Commitment" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "contractAddress" VARCHAR(42) NOT NULL,
    "onchainId" INTEGER,
    "metadataHash" VARCHAR(66) NOT NULL,
    "projectId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "conditionText" VARCHAR(500) NOT NULL,
    "actionText" VARCHAR(500) NOT NULL,
    "recipientRule" VARCHAR(300) NOT NULL,
    "triggerType" "TriggerType" NOT NULL,
    "sourceProjectId" TEXT,
    "parentId" TEXT,
    "amount" VARCHAR(40) NOT NULL,
    "deadline" TIMESTAMP(3) NOT NULL,
    "maintainerAddress" VARCHAR(42) NOT NULL,
    "funderAddress" VARCHAR(42) NOT NULL,
    "status" "CommitmentStatus",
    "contributorAddress" VARCHAR(42),
    "submissionHash" VARCHAR(66),
    "activatedAt" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Commitment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Submission" (
    "id" TEXT NOT NULL,
    "commitmentId" TEXT NOT NULL,
    "contributorId" TEXT NOT NULL,
    "contributorAddress" VARCHAR(42) NOT NULL,
    "prUrl" VARCHAR(200) NOT NULL,
    "prIsSimulated" BOOLEAN NOT NULL,
    "description" VARCHAR(2000) NOT NULL,
    "status" "SubmissionStatus" NOT NULL DEFAULT 'PENDING',
    "rejectionReason" VARCHAR(500),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "submissionHash" VARCHAR(66) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Submission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepoEvent" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "type" "TriggerType" NOT NULL,
    "version" VARCHAR(40) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "advisoryId" VARCHAR(60),
    "source" "RepoEventSource" NOT NULL,
    "eventKey" VARCHAR(66) NOT NULL,
    "idempotencyKey" VARCHAR(80) NOT NULL,
    "createdById" TEXT,
    "status" "RepoEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "txHash" VARCHAR(66),
    "matchedOnchainIds" INTEGER[],
    "error" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RepoEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChainTransaction" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "hash" VARCHAR(66) NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "fromAddress" VARCHAR(42) NOT NULL,
    "commitmentId" TEXT,
    "status" "TxStatus" NOT NULL DEFAULT 'PENDING',
    "blockNumber" BIGINT,
    "blockHash" VARCHAR(66),
    "gasUsed" VARCHAR(40),
    "errorMessage" VARCHAR(300),
    "replacedBy" VARCHAR(66),
    "initiatedById" TEXT,
    "viaDemoSigner" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChainTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChainEventLog" (
    "id" TEXT NOT NULL,
    "chainId" INTEGER NOT NULL,
    "contractAddress" VARCHAR(42) NOT NULL,
    "txHash" VARCHAR(66) NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "blockTimestamp" TIMESTAMP(3) NOT NULL,
    "eventName" VARCHAR(40) NOT NULL,
    "onchainCommitmentId" INTEGER,
    "args" JSONB NOT NULL,

    CONSTRAINT "ChainEventLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "kind" VARCHAR(40) NOT NULL,
    "message" VARCHAR(300) NOT NULL,
    "projectId" TEXT,
    "commitmentId" TEXT,
    "actorAddress" VARCHAR(42),
    "isSimulated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncState" (
    "id" VARCHAR(80) NOT NULL,
    "lastBlock" BIGINT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncState_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RateLimitBucket" (
    "key" VARCHAR(160) NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("key","windowStart")
);

-- CreateTable
CREATE TABLE "DemoState" (
    "id" VARCHAR(40) NOT NULL,
    "snapshotId" VARCHAR(80) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DemoState_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_address_key" ON "User"("address");

-- CreateIndex
CREATE UNIQUE INDEX "AuthNonce_nonce_key" ON "AuthNonce"("nonce");

-- CreateIndex
CREATE INDEX "AuthNonce_expiresAt_idx" ON "AuthNonce"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Project_slug_key" ON "Project"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Project_onchainKey_key" ON "Project"("onchainKey");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectDependency_projectId_dependsOnId_key" ON "ProjectDependency"("projectId", "dependsOnId");

-- CreateIndex
CREATE INDEX "ProjectMember_userId_idx" ON "ProjectMember"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMember_projectId_userId_role_key" ON "ProjectMember"("projectId", "userId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "Commitment_metadataHash_key" ON "Commitment"("metadataHash");

-- CreateIndex
CREATE INDEX "Commitment_projectId_idx" ON "Commitment"("projectId");

-- CreateIndex
CREATE INDEX "Commitment_status_idx" ON "Commitment"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Commitment_contractAddress_onchainId_key" ON "Commitment"("contractAddress", "onchainId");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_submissionHash_key" ON "Submission"("submissionHash");

-- CreateIndex
CREATE INDEX "Submission_commitmentId_status_idx" ON "Submission"("commitmentId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Submission_commitmentId_contributorAddress_prUrl_key" ON "Submission"("commitmentId", "contributorAddress", "prUrl");

-- CreateIndex
CREATE UNIQUE INDEX "RepoEvent_eventKey_key" ON "RepoEvent"("eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "RepoEvent_idempotencyKey_key" ON "RepoEvent"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "ChainTransaction_hash_key" ON "ChainTransaction"("hash");

-- CreateIndex
CREATE INDEX "ChainTransaction_commitmentId_idx" ON "ChainTransaction"("commitmentId");

-- CreateIndex
CREATE INDEX "ChainEventLog_contractAddress_onchainCommitmentId_idx" ON "ChainEventLog"("contractAddress", "onchainCommitmentId");

-- CreateIndex
CREATE INDEX "ChainEventLog_blockNumber_idx" ON "ChainEventLog"("blockNumber");

-- CreateIndex
CREATE UNIQUE INDEX "ChainEventLog_chainId_txHash_logIndex_key" ON "ChainEventLog"("chainId", "txHash", "logIndex");

-- CreateIndex
CREATE INDEX "Activity_createdAt_idx" ON "Activity"("createdAt");

-- CreateIndex
CREATE INDEX "RateLimitBucket_windowStart_idx" ON "RateLimitBucket"("windowStart");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependency" ADD CONSTRAINT "ProjectDependency_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectDependency" ADD CONSTRAINT "ProjectDependency_dependsOnId_fkey" FOREIGN KEY ("dependsOnId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_sourceProjectId_fkey" FOREIGN KEY ("sourceProjectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Commitment" ADD CONSTRAINT "Commitment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Commitment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_commitmentId_fkey" FOREIGN KEY ("commitmentId") REFERENCES "Commitment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_contributorId_fkey" FOREIGN KEY ("contributorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Submission" ADD CONSTRAINT "Submission_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoEvent" ADD CONSTRAINT "RepoEvent_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepoEvent" ADD CONSTRAINT "RepoEvent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChainTransaction" ADD CONSTRAINT "ChainTransaction_commitmentId_fkey" FOREIGN KEY ("commitmentId") REFERENCES "Commitment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChainTransaction" ADD CONSTRAINT "ChainTransaction_initiatedById_fkey" FOREIGN KEY ("initiatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
