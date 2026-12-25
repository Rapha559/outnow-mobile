export type ContentReviewStatus = {id:string;status:'PENDING'|'APPROVED'|'REJECTED';decisionNote?:string|null};
export function contentReviewStatusMessage(review:ContentReviewStatus|null|undefined): string {
  if (!review) return '';
  if (review.status==='PENDING') return 'Awaiting moderation. Your previously approved content remains public.';
  if (review.status==='REJECTED') return 'Last proposal rejected. The previous content remains public.'+(review.decisionNote?' '+review.decisionNote:'');
  return 'Last content proposal approved.';
}
