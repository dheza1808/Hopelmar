import type { Job, JobActivityLog, JobAdditionalCostEntry } from '../types';

const SAVED_ADDITIONAL_COST_PREFIX = 'Menyimpan biaya tambahan Rp ';

export const getJobAdditionalCostHistory = (
  job: Job,
  activityLogs: JobActivityLog[] = [],
): JobAdditionalCostEntry[] => {
  if (job.additionalCostHistory?.length) return job.additionalCostHistory;

  const legacyEntries = activityLogs.flatMap((log) => {
    if (
      (log.jobId !== job.id && log.jobNo !== job.jobNo)
      || !log.action.startsWith(SAVED_ADDITIONAL_COST_PREFIX)
    ) {
      return [];
    }

    const amountText = log.action.slice(SAVED_ADDITIONAL_COST_PREFIX.length).match(/^[\d.,]+/)?.[0];
    const amount = amountText ? Number(amountText.replace(/[^\d]/g, '')) : 0;
    if (!Number.isFinite(amount) || amount <= 0) return [];

    return [{
      id: log.id,
      amount,
      description: log.action.match(/\((.*)\)$/)?.[1] || '',
      createdAt: log.createdAt,
      actorName: log.actorName,
      actorRole: log.actorRole,
    }];
  });
  if (legacyEntries.length) return legacyEntries.reverse();

  if (job.additionalCost > 0) {
    return [{
      id: `legacy-${job.id}`,
      amount: job.additionalCost,
      description: job.additionalCostDescription || '',
      createdAt: job.date || '',
      actorName: 'Data sebelumnya',
      actorRole: 'staff',
    }];
  }

  return [];
};
