import type {
  ReviewApplicationDetail as DomainReviewApplicationDetail,
  ReviewQueueItem as DomainReviewQueueItem,
  ReviewQueueQuery as DomainReviewQueueQuery,
} from "../domain/review";

export type ReviewApplicationDetail = DomainReviewApplicationDetail;
export type ReviewQueueItem = DomainReviewQueueItem;
export type ReviewQueueQuery = DomainReviewQueueQuery;

export type ReviewQueuePage = {
  readonly items: readonly ReviewQueueItem[];
  readonly nextCursor: string | null;
};
