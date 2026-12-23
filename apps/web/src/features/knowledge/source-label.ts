import type { ChatSource } from '@resolveai/shared';

/** For example "policy.pdf, page 2". */
export const sourceLabel = ({ documentName, heading, page }: ChatSource) =>
  [documentName, heading ?? (page !== null && `page ${page}`)].filter(Boolean).join(', ');
