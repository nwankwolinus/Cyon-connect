import type {
  ReviewApplicationDetail as DomainReviewApplicationDetail,
  ReviewApplicationSupplement as DomainReviewApplicationSupplement,
  ReviewMemberMatch as DomainReviewMemberMatch,
  ReviewQueueItem as DomainReviewQueueItem,
  ReviewQueueQuery as DomainReviewQueueQuery,
} from "../domain/review";

export type ReviewApplicationDetail = DomainReviewApplicationDetail;
export type ReviewApplicationSupplement = DomainReviewApplicationSupplement;
export type ReviewMemberMatch = DomainReviewMemberMatch;
export type ReviewQueueItem = DomainReviewQueueItem;
export type ReviewQueueQuery = DomainReviewQueueQuery;

export type ReviewQueuePage = {
  readonly items: readonly ReviewQueueItem[];
  readonly nextCursor: string | null;
};
