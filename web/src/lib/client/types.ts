import type { DisplayStatus, OnchainStatus, TriggerType } from "@/lib/shared/domain";

export type CommitmentView = {
  id: string; onchainId: number | null; title: string;
  project: { id: string; slug: string; label: string; name: string };
  triggerType: TriggerType; triggerLabel: string;
  source: { slug: string; label: string; name: string } | null;
  parent: { id: string; onchainId: number | null; title: string; displayStatus: DisplayStatus } | null;
  children: { id: string; onchainId: number | null; title: string; displayStatus: DisplayStatus }[];
  conditionText: string; actionText: string; recipientRule: string;
  amount: string; deadline: string; maintainerAddress: string; funderAddress: string;
  status: OnchainStatus | null; displayStatus: DisplayStatus; contributorAddress: string | null;
  activatedAt: string | null; createdAt: string; pendingSubmissions: number;
};
