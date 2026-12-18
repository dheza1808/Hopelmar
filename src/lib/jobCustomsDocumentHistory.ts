import type { Job, JobCustomsDocumentEntry } from '../types';

export const getJobCustomsDocumentHistory = (job: Job): JobCustomsDocumentEntry[] => {
  if (job.customsDocumentHistory?.length) return job.customsDocumentHistory;

  return (job.customsDocumentNotes || '')
    .split(/[\n,;]+/)
    .map((documentName) => documentName.trim())
    .filter(Boolean)
    .map((documentName, index) => ({
      id: `legacy-${job.id}-${index}`,
      documentNumber: '',
      documentName,
      issuedAt: '',
      recordedAt: job.date || '',
      recordedBy: 'Data sebelumnya',
    }));
};
