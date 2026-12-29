import { describe, expect, it } from "vite-plus/test";
import type { ExtractedEvent } from "@/shared_types";
import { buildIcs, sanitizeFileName } from "@/utils/ics";

const RESERVED_FILENAME_CHARACTERS = /[\\/:*?"<>|]/u;

const UID_REGEX =
  /^UID:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function baseEvent(overrides: Partial<ExtractedEvent> = {}): ExtractedEvent {
  return {
    end: "2025-12-16T11:00:00+09:00",
    start: "2025-12-16T10:00:00+09:00",
    title: "予定",
    ...overrides,
  };
}

const utf8 = new TextEncoder();

function physicalLines(ics: string | null): string[] {
  return (ics ?? "").split("\r\n");
}

function unfoldProperty(ics: string | null, name: string): string | null {
  const lines = physicalLines(ics);
  const index = lines.findIndex((line) => line.startsWith(`${name}:`));
  if (index === -1) {
    return null;
  }
  let value = lines[index];
  for (const line of lines.slice(index + 1)) {
    if (!line.startsWith(" ")) {
      break;
    }
    value += line.slice(1);
  }
  return value;
}

function expectFoldedWithinLimit(ics: string | null): void {
  for (const line of physicalLines(ics)) {
    expect(utf8.encode(line).length).toBeLessThanOrEqual(75);
  }
}

function expectNoSplitCodePoints(ics: string | null): void {
  for (const line of physicalLines(ics)) {
    expect(line).toBe(line.toWellFormed());
  }
}

describe("src/utils/ics.ts", () => {
  it("escapes special characters and strips \\r", () => {
    const ics = buildIcs(
      baseEvent({
        description: "F, G; H\\I\nJ\r",
        title: "A, B; C\\D\nE",
      })
    );
    expect(ics).not.toBeNull();
    const summaryLine = ics
      ?.split("\r\n")
      .find((line) => line.startsWith("SUMMARY:"));
    expect(summaryLine).toBe("SUMMARY:A\\, B\\; C\\\\D\\nE");
    const descriptionLine = ics
      ?.split("\r\n")
      .find((line) => line.startsWith("DESCRIPTION:"));
    expect(descriptionLine).toBe("DESCRIPTION:F\\, G\\; H\\\\I\\nJ");
    expect(ics).not.toContain("\r\n\r");
  });

  it("folds lines longer than 75 characters", () => {
    const longTitle = "A".repeat(100);
    const ics = buildIcs(baseEvent({ title: longTitle }));
    expect(ics).not.toBeNull();
    expect(ics).toContain("\r\n ");

    const rawLines = (ics ?? "").split("\r\n");
    let reconstructed = "";
    let collecting = false;
    for (const line of rawLines) {
      if (line.startsWith("SUMMARY:")) {
        collecting = true;
        reconstructed = line.slice("SUMMARY:".length);
        continue;
      }
      if (collecting && line.startsWith(" ")) {
        reconstructed += line.slice(1);
        continue;
      }
      if (collecting) {
        break;
      }
    }
    expect(reconstructed).toBe(longTitle);
  });

  it("folds long Japanese text so every physical line stays within 75 octets", () => {
    const description = "会議の議事録を共有します。".repeat(20);
    const ics = buildIcs(baseEvent({ description }));
    expect(ics).not.toBeNull();
    expectFoldedWithinLimit(ics);
    expectNoSplitCodePoints(ics);
    expect(unfoldProperty(ics, "DESCRIPTION")).toBe(
      `DESCRIPTION:${description}`
    );
  });

  it("does not split surrogate pairs at a fold boundary", () => {
    for (let prefix = 0; prefix < 8; prefix += 1) {
      const title = `${"A".repeat(60 + prefix)}${"😀".repeat(30)}`;
      const ics = buildIcs(baseEvent({ title }));
      expect(ics).not.toBeNull();
      expectFoldedWithinLimit(ics);
      expectNoSplitCodePoints(ics);
      expect(unfoldProperty(ics, "SUMMARY")).toBe(`SUMMARY:${title}`);
    }
  });

  it("keeps a line of exactly 75 octets unfolded and folds a 76-octet line", () => {
    const exact = buildIcs(
      baseEvent({ title: "A".repeat(75 - "SUMMARY:".length) })
    );
    expect(physicalLines(exact)).toContain(`SUMMARY:${"A".repeat(67)}`);
    expect(unfoldProperty(exact, "SUMMARY")).toBe(`SUMMARY:${"A".repeat(67)}`);
    expect(physicalLines(exact).some((line) => line.startsWith(" "))).toBe(
      false
    );

    const over = buildIcs(baseEvent({ title: "A".repeat(68) }));
    expect(physicalLines(over)).toContain(`SUMMARY:${"A".repeat(67)}`);
    expect(physicalLines(over)).toContain(" A");
    expectFoldedWithinLimit(over);
  });

  it("folds at the 75-octet boundary with multi-byte characters", () => {
    const exact = buildIcs(baseEvent({ title: `${"あ".repeat(22)}A` }));
    expect(physicalLines(exact)).toContain(`SUMMARY:${"あ".repeat(22)}A`);

    const over = buildIcs(baseEvent({ title: `${"あ".repeat(22)}AB` }));
    expect(physicalLines(over)).toContain(`SUMMARY:${"あ".repeat(22)}A`);
    expect(physicalLines(over)).toContain(" B");

    const shifted = buildIcs(baseEvent({ title: "あ".repeat(23) }));
    expect(physicalLines(shifted)).toContain(`SUMMARY:${"あ".repeat(22)}`);
    expect(physicalLines(shifted)).toContain(" あ");
    expectFoldedWithinLimit(shifted);
  });

  it("keeps continuation lines within 75 octets including the leading space", () => {
    const description = "あ".repeat(200) + "😀".repeat(50) + "A".repeat(200);
    const ics = buildIcs(baseEvent({ description }));
    expectFoldedWithinLimit(ics);
    expectNoSplitCodePoints(ics);
    const continuation = physicalLines(ics).filter((line) =>
      line.startsWith(" ")
    );
    expect(continuation.length).toBeGreaterThan(1);
    expect(unfoldProperty(ics, "DESCRIPTION")).toBe(
      `DESCRIPTION:${description}`
    );
  });

  it("formats an all-day event with exclusive end date", () => {
    const ics = buildIcs(
      baseEvent({ allDay: true, end: undefined, start: "2025-12-16" })
    );
    expect(ics).not.toBeNull();
    expect(ics).toContain("DTSTART;VALUE=DATE:20251216\r\n");
    expect(ics).toContain("DTEND;VALUE=DATE:20251217\r\n");
  });

  it("formats a timed event converted to UTC", () => {
    const ics = buildIcs(
      baseEvent({
        end: "2025-12-16T11:00:00+09:00",
        start: "2025-12-16T10:00:00+09:00",
      })
    );
    expect(ics).not.toBeNull();
    expect(ics).toContain("DTSTART:20251216T010000Z\r\n");
    expect(ics).toContain("DTEND:20251216T020000Z\r\n");
  });

  it("returns null when the date range cannot be computed", () => {
    expect(buildIcs(baseEvent({ start: "" }))).toBeNull();
  });

  it("omits LOCATION/DESCRIPTION lines when those fields are empty", () => {
    const ics = buildIcs(baseEvent({ description: "", location: "" }));
    expect(ics).not.toBeNull();
    expect(ics).not.toContain("LOCATION:");
    expect(ics).not.toContain("DESCRIPTION:");
  });

  it("has the expected VCALENDAR/VEVENT structure", () => {
    const ics = buildIcs(baseEvent());
    expect(ics).not.toBeNull();
    expect(ics?.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics?.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("VERSION:2.0");
    expect(ics).toContain("BEGIN:VEVENT");
    expect(ics).toContain("END:VEVENT");
  });

  it("falls back to 予定 when the title is only whitespace", () => {
    const ics = buildIcs(baseEvent({ title: "   " }));
    const summaryLine = ics
      ?.split("\r\n")
      .find((line) => line.startsWith("SUMMARY:"));
    expect(summaryLine).toBe("SUMMARY:予定");
  });

  it("omits LOCATION/DESCRIPTION lines when those fields are only whitespace", () => {
    const ics = buildIcs(baseEvent({ description: "   ", location: " " }));
    expect(ics).not.toBeNull();
    expect(ics).not.toContain("LOCATION:");
    expect(ics).not.toContain("DESCRIPTION:");
  });

  it("emits a trimmed LOCATION line when a location is present", () => {
    const ics = buildIcs(baseEvent({ location: " 会議室A " }));
    expect(ics).toContain("LOCATION:会議室A\r\n");
  });

  it("escapes every occurrence of special characters and strips every CR", () => {
    const ics = buildIcs(
      baseEvent({
        description: "H\rI\rJ",
        title: "A\\B\\C\nD\nE;F;G",
      })
    );
    const summaryLine = ics
      ?.split("\r\n")
      .find((line) => line.startsWith("SUMMARY:"));
    expect(summaryLine).toBe("SUMMARY:A\\\\B\\\\C\\nD\\nE\\;F\\;G");
    const descriptionLine = ics
      ?.split("\r\n")
      .find((line) => line.startsWith("DESCRIPTION:"));
    expect(descriptionLine).toBe("DESCRIPTION:HIJ");
  });

  it("does not leave a dangling fold separator for a line of exactly 2x75 characters", () => {
    const title = "A".repeat(142);
    const ics = buildIcs(baseEvent({ title }));
    expect(ics).not.toBeNull();
    const rawLines = (ics ?? "").split("\r\n");
    expect(rawLines.every((line) => line !== " ")).toBe(true);

    let reconstructed = "";
    let collecting = false;
    for (const line of rawLines) {
      if (line.startsWith("SUMMARY:")) {
        collecting = true;
        reconstructed = line.slice("SUMMARY:".length);
        continue;
      }
      if (collecting && line.startsWith(" ")) {
        reconstructed += line.slice(1);
        continue;
      }
      if (collecting) {
        break;
      }
    }
    expect(reconstructed).toBe(title);
  });

  it("generates a UUID-formatted UID", () => {
    const ics = buildIcs(baseEvent());
    const uidLine = ics?.split("\r\n").find((line) => line.startsWith("UID:"));
    expect(uidLine).toMatch(UID_REGEX);
  });
});

describe("sanitizeFileName", () => {
  it("keeps the event name while removing filesystem-reserved characters", () => {
    const name = sanitizeFileName('Planning\\/:*?"<>|meeting');
    expect(name).toContain("Planning");
    expect(name).toContain("meeting");
    expect(name).not.toMatch(RESERVED_FILENAME_CHARACTERS);
  });

  it("provides a nonempty filename for a blank title", () => {
    expect(sanitizeFileName(" \t ").trim()).not.toBe("");
  });

  it("truncates a long title before appending the file extension", () => {
    const prefix = "Team meeting ".repeat(7);
    const name = sanitizeFileName(`${prefix}end of title`);
    expect(name).toHaveLength(80);
    expect(prefix.startsWith(name)).toBe(true);
  });
});
