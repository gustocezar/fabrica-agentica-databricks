import type { PaymentEvidence, PaymentPlanRevision } from './types.ts';

export function paymentEvidenceForRevision(revision: PaymentPlanRevision): PaymentEvidence | undefined {
  const { evidence, reservation, scope } = revision;
  if (!evidence || revision.authorizedAt === undefined || evidence.revision !== revision.version ||
      evidence.attemptId !== reservation?.id || (scope.inputDigest && evidence.inputDigest !== scope.inputDigest)) {
    return undefined;
  }
  return evidence;
}
