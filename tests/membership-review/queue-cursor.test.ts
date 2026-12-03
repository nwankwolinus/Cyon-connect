import { describe, expect, it } from "vitest";
import { rememberQueuePageCursor } from "@/modules/membership-review/presentation/queue-cursor";

describe("review queue cursor history", () => {
  it("stores the cursor used to load each page so Previous returns to that page", () => {
    const pageTwoCursor = "cursor-for-page-two";
    const pageThreeCursor = "cursor-for-page-three";
    const afterPageTwo = rememberQueuePageCursor([null], 1, pageTwoCursor);
    const afterPageThree = rememberQueuePageCursor(afterPageTwo, 2, pageThreeCursor);

    expect(afterPageThree).toEqual([null, pageTwoCursor, pageThreeCursor]);
    expect(afterPageThree[1]).toBe(pageTwoCursor);
    expect(afterPageThree[0]).toBeNull();
  });

  it("drops stale forward cursors when navigating to an earlier page", () => {
    expect(rememberQueuePageCursor([null, "page-two", "page-three"], 1, "page-two")).toEqual([
      null,
      "page-two",
    ]);
  });
});
