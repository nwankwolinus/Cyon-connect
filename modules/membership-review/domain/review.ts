import { z } from "zod";

export const reviewableApplicationStatusSchema = z.enum(["submitted", "under_review", "on_hold"]);
export const reviewDetailStatusSchema = z.enum([
  "submitted",
  "under_review",
  "on_hold",
  "approved",
  "rejected",
]);
export const applicationScreeningInputSchema = z
  .object({
    outcome: z.enum(["confirmed_duplicate", "not_duplicate", "inconclusive"]),
    rationale: z.string().trim().min(1).max(2000),
    evidenceReference: z.string().trim().min(1).max(500).nullable(),
    operationId: z.string().uuid(),
  })
  .strict();
export const applicationDecisionInputSchema = z
  .object({
    decision: z.enum(["approved", "rejected"]),
    memberResolution: z.enum(["new_member", "existing_member"]).nullable(),
    existingMemberId: z.string().uuid().nullable(),
    rationale: z.string().trim().min(1).max(2000),
    evidenceReference: z.string().trim().min(1).max(500).nullable(),
    operationId: z.string().uuid(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.decision === "rejected" &&
      (value.memberResolution !== null || value.existingMemberId !== null)
    ) {
      context.addIssue({ code: "custom", message: "Invalid rejection shape" });
    }
    if (value.decision === "approved" && value.memberResolution === null) {
      context.addIssue({ code: "custom", message: "Approval requires member resolution" });
    }
    if (value.memberResolution === "new_member" && value.existingMemberId !== null) {
      context.addIssue({
        code: "custom",
        message: "New member resolution cannot include a member id",
      });
    }
    if (value.memberResolution === "existing_member" && value.existingMemberId === null) {
      context.addIssue({
        code: "custom",
        message: "Existing member resolution requires a member id",
      });
    }
  });
export const reviewQueueQuerySchema = z
  .object({
    status: reviewableApplicationStatusSchema.optional(),
    search: z.string().trim().max(100).optional(),
    limit: z.number().int().min(1).max(50).default(25),
    cursor: z.string().max(512).optional(),
  })
  .strict();

export const reviewQueueItemSchema = z
  .object({
    applicationReference: z.string().uuid(),
    submittedAt: z.string().datetime({ offset: true }),
    status: reviewableApplicationStatusSchema,
    applicantName: z.string().nullable(),
    screeningOutcome: z.enum(["confirmed_duplicate", "not_duplicate", "inconclusive"]).nullable(),
    isResubmission: z.boolean(),
    consentGate: z.enum(["clear", "blocked"]).nullable(),
  })
  .strict();

const nullableString = z.string().nullable();
const sacramentSchema = z
  .object({
    status: z.enum(["received", "not_received", "unknown"]).nullable(),
    date: nullableString,
    place: nullableString,
  })
  .strict();

const optionalOrdinaryFields = {
  addresses: z
    .object({
      residential: z
        .object({
          street: nullableString,
          area: nullableString,
          city: nullableString,
          state: nullableString,
          country: nullableString,
        })
        .strict(),
      permanentSameAsResidential: z.boolean().nullable(),
      permanent: z
        .object({
          street: nullableString,
          area: nullableString,
          city: nullableString,
          state: nullableString,
          country: nullableString,
        })
        .strict()
        .nullable(),
    })
    .strict()
    .optional(),
  sacraments: z
    .object({
      baptism: sacramentSchema.nullable(),
      firstHolyCommunion: sacramentSchema.nullable(),
      confirmation: sacramentSchema.nullable(),
      matrimony: sacramentSchema.nullable(),
    })
    .strict()
    .optional(),
};

export const reviewApplicationDetailSchema = z
  .object({
    applicationReference: z.string().uuid(),
    status: reviewDetailStatusSchema,
    submittedAt: z.string().datetime({ offset: true }),
    screeningOutcome: z.enum(["confirmed_duplicate", "not_duplicate", "inconclusive"]).nullable(),
    isResubmission: z.boolean(),
    resubmittedFromReference: z.string().uuid().nullable(),
    consentGate: z.enum(["clear", "blocked"]).nullable(),
    applicant: z
      .object({
        identity: z
          .object({
            firstName: nullableString,
            middleName: nullableString,
            surname: nullableString,
            sex: z.enum(["male", "female"]).optional(),
            maritalStatus: z
              .enum(["single", "married", "separated", "divorced", "widowed"])
              .optional(),
          })
          .strict(),
        contact: z.object({ verifiedEmail: nullableString, primaryPhone: nullableString }).strict(),
        parishHistory: z
          .object({
            currentlyBelongsElsewhere: z.boolean().nullable(),
            currentParish: z
              .object({ name: nullableString, location: nullableString })
              .strict()
              .nullable(),
            previouslyBelongedElsewhere: z.boolean().nullable(),
            previousParish: z
              .object({ name: nullableString, location: nullableString })
              .strict()
              .nullable(),
            journey: z.enum(["transferring", "returning", "first_time"]).nullable(),
          })
          .strict(),
        occupation: z.object({ status: nullableString, description: nullableString }).strict(),
        societies: z.array(z.string()),
        ...optionalOrdinaryFields,
      })
      .strict(),
  })
  .strict();

export type ReviewQueueItem = z.infer<typeof reviewQueueItemSchema>;
export type ReviewApplicationDetail = z.infer<typeof reviewApplicationDetailSchema>;
export type ReviewQueueQuery = z.infer<typeof reviewQueueQuerySchema>;
