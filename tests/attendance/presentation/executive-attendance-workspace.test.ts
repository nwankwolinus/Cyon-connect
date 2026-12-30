// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionInputSchema } from "@/modules/attendance/domain/contracts";
import { ExecutiveAttendanceWorkspace } from "@/modules/attendance/presentation/executive-attendance-workspace";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("executive attendance workspace session creation", () => {
  it("submits the complete form as a valid timezone-qualified draft-session payload", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
            status: "draft",
            createdAt: "2026-12-13T13:00:00.000Z",
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      React.createElement(ExecutiveAttendanceWorkspace, {
        capabilities: {
          accountType: "member",
          memberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
          canMemberAttend: true,
          canCreateSession: true,
          canReadSession: true,
          canManageQr: true,
          canManualMark: true,
          canCorrectRecord: true,
          canReadReport: true,
        },
        initialSessions: [],
      }),
    );

    fireEvent.change(screen.getByPlaceholderText("e.g. December Monthly General Meeting"), {
      target: { value: "December Monthly General Meeting" },
    });
    fireEvent.change(screen.getByRole("combobox"), {
      target: { value: "monthly_general_meeting" },
    });
    const locationToggle = screen.getByLabelText(
      "Disable QR check-in for this session",
    ) as HTMLInputElement;
    expect(locationToggle.checked).toBe(true);

    const localTimes = [
      "2026-12-13T14:00",
      "2026-12-13T16:00",
      "2026-12-13T13:45",
      "2026-12-13T14:15",
      "2026-12-13T16:15",
    ];
    const dateTimeInputs = container.querySelectorAll<HTMLInputElement>(
      'input[type="datetime-local"]',
    );
    expect(dateTimeInputs).toHaveLength(localTimes.length);
    localTimes.forEach((value, index) => {
      fireEvent.change(dateTimeInputs[index]!, { target: { value } });
    });
    fireEvent.click(screen.getByLabelText("Enable paper/manual fallback register"));
    fireEvent.submit(container.querySelector("form")!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/attendance/sessions");
    expect(options?.method).toBe("POST");
    const payload = JSON.parse(String(options?.body)) as Record<string, unknown>;

    expect(payload).toEqual({
      meetingTitle: "December Monthly General Meeting",
      meetingCategory: "monthly_general_meeting",
      meetingReference: null,
      scheduledStartsAt: new Date(localTimes[0]!).toISOString(),
      scheduledEndsAt: new Date(localTimes[1]!).toISOString(),
      windowOpensAt: new Date(localTimes[2]!).toISOString(),
      lateAfterAt: new Date(localTimes[3]!).toISOString(),
      windowClosesAt: new Date(localTimes[4]!).toISOString(),
      paperFallbackEnabled: true,
      locationVerificationRequired: true,
    });
    expect(createSessionInputSchema.safeParse(payload).success).toBe(true);
    expect(await screen.findByText(/Session created/)).toBeTruthy();
  });

  it("shows the invalid time field when a complete form violates the attendance-window order", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          message: "Late After must be at or after Window Opens.",
          errors: [
            {
              field: "lateAfterAt",
              message: "Late After must be at or after Window Opens.",
            },
          ],
        }),
        { status: 400, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      React.createElement(ExecutiveAttendanceWorkspace, {
        capabilities: {
          accountType: "member",
          memberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
          canMemberAttend: true,
          canCreateSession: true,
          canReadSession: true,
          canManageQr: true,
          canManualMark: true,
          canCorrectRecord: true,
          canReadReport: true,
        },
        initialSessions: [],
      }),
    );

    fireEvent.change(screen.getByPlaceholderText("e.g. December Monthly General Meeting"), {
      target: { value: "December Monthly General Meeting" },
    });
    const localTimes = [
      "2026-12-13T14:00",
      "2026-12-13T16:00",
      "2026-12-13T15:00",
      "2026-12-13T14:15",
      "2026-12-13T16:15",
    ];
    const dateTimeInputs = container.querySelectorAll<HTMLInputElement>(
      'input[type="datetime-local"]',
    );
    localTimes.forEach((value, index) => {
      fireEvent.change(dateTimeInputs[index]!, { target: { value } });
    });
    fireEvent.submit(container.querySelector("form")!);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Late After must be at or after Window Opens.");
    expect(fetchMock).toHaveBeenCalledOnce();
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    const result = createSessionInputSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({
        path: ["lateAfterAt"],
        message: "Late After must be at or after Window Opens.",
      });
    }
  });

  it("allows draft creation with location verification explicitly disabled and no venue coordinates", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            sessionReference: "3f1937e0-5f82-44d9-b919-7189649763b2",
            status: "draft",
            createdAt: "2026-12-13T13:00:00.000Z",
          }),
          { status: 201, headers: { "content-type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const { container } = render(
      React.createElement(ExecutiveAttendanceWorkspace, {
        capabilities: {
          accountType: "member",
          memberId: "5cb21e18-b2db-4729-a981-d080b52f936c",
          canMemberAttend: true,
          canCreateSession: true,
          canReadSession: true,
          canManageQr: true,
          canManualMark: true,
          canCorrectRecord: true,
          canReadReport: true,
        },
        initialSessions: [],
      }),
    );
    fireEvent.change(screen.getByPlaceholderText("e.g. December Monthly General Meeting"), {
      target: { value: "Location-Free Test Meeting" },
    });
    fireEvent.click(screen.getByLabelText("Disable QR check-in for this session"));
    const localTimes = [
      "2026-12-13T14:00",
      "2026-12-13T16:00",
      "2026-12-13T13:45",
      "2026-12-13T14:15",
      "2026-12-13T16:15",
    ];
    container
      .querySelectorAll<HTMLInputElement>('input[type="datetime-local"]')
      .forEach((input, index) => fireEvent.change(input, { target: { value: localTimes[index] } }));
    fireEvent.submit(container.querySelector("form")!);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const payload = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(payload).toMatchObject({
      locationVerificationRequired: false,
    });
    expect(createSessionInputSchema.safeParse(payload).success).toBe(true);
  });
});
