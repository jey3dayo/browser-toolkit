import { describe, expect, it } from "vite-plus/test";
import {
  formatLocalYyyyMmDdFromDate,
  formatUtcDateTimeFromDate,
  nextDateYyyyMmDd,
  parseDateOnlyToYyyyMmDd,
  parseDateTimeLoose,
} from "@/utils/date_utils";

const YYYYMMDD_REGEX = /^\d{8}$/;

function localParts(date: Date | null): number[] | null {
  return date
    ? [
        date.getFullYear(),
        date.getMonth() + 1,
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds(),
      ]
    : null;
}

describe("src/utils/date_utils.ts", () => {
  it("parses date-only inputs to YYYYMMDD", () => {
    expect(parseDateOnlyToYyyyMmDd("2025-1-2")).toBe("20250102");
    expect(parseDateOnlyToYyyyMmDd("2025/01/02")).toBe("20250102");
    expect(parseDateOnlyToYyyyMmDd("2025年1月2日")).toBe("20250102");
    expect(parseDateOnlyToYyyyMmDd("2025-02-30")).toBeNull();
    expect(parseDateOnlyToYyyyMmDd("12/16")).toMatch(YYYYMMDD_REGEX);
  });

  it("parses ISO-ish datetime with timezone offsets", () => {
    const parsed = parseDateTimeLoose("2025-12-16T10:00:00+09:00");
    expect(parsed).not.toBeNull();
    expect(parsed?.toISOString()).toBe("2025-12-16T01:00:00.000Z");
  });

  it("parses datetime inputs without year", () => {
    const parsed = parseDateTimeLoose("12/16 10:00");
    expect(parsed).not.toBeNull();
  });

  it("parses Japanese hour notation", () => {
    const parsed = parseDateTimeLoose("2025-12-16 10時");
    expect(parsed).not.toBeNull();
  });

  it("formats UTC datetime as YYYYMMDDTHHMMSSZ", () => {
    const date = new Date("2025-12-16T01:02:03.000Z");
    expect(formatUtcDateTimeFromDate(date)).toBe("20251216T010203Z");
  });

  it("formats local date as YYYYMMDD", () => {
    const date = new Date(2025, 0, 2, 12, 0, 0);
    expect(formatLocalYyyyMmDdFromDate(date)).toBe("20250102");
  });

  it("computes next date for YYYYMMDD", () => {
    expect(nextDateYyyyMmDd("20250131")).toBe("20250201");
  });

  it("parses a date followed by a colon-less timezone offset", () => {
    const parsed = parseDateTimeLoose("2025-12-16 +0900");
    expect(parsed).not.toBeNull();
    expect(parsed?.toISOString()).toBe("2025-12-15T15:00:00.000Z");
  });

  it("does not treat a trailing 4-digit number as a time", () => {
    expect(parseDateTimeLoose("2025-12-16 1000")).toBeNull();
  });

  it("parses Japanese hour, minute and second notation", () => {
    const parsed = parseDateTimeLoose("2026年12月4日 14時30分45秒");
    expect(localParts(parsed)).toEqual([2026, 12, 4, 14, 30, 45]);
  });

  it("parses Japanese hour and minute notation without seconds", () => {
    const parsed = parseDateTimeLoose("2026年12月4日 14時30分");
    expect(localParts(parsed)).toEqual([2026, 12, 4, 14, 30, 0]);
  });

  it("parses full-width digits and colons", () => {
    const parsed = parseDateTimeLoose("２０２６年１２月４日 １４：３０");
    expect(localParts(parsed)).toEqual([2026, 12, 4, 14, 30, 0]);
  });

  it("parses a JST suffix as local time", () => {
    expect(localParts(parseDateTimeLoose("2026-12-04 14:30 JST"))).toEqual([
      2026, 12, 4, 14, 30, 0,
    ]);
  });

  it("parses a 日本時間 suffix as local time", () => {
    for (const input of [
      "2026-12-04 14:30 日本時間",
      "2026-12-04 14:30日本時間",
      "日本時間 2026-12-04 14:30",
    ]) {
      expect(localParts(parseDateTimeLoose(input)), input).toEqual([
        2026, 12, 4, 14, 30, 0,
      ]);
    }
  });

  it("parses a timezone offset separated from the time by a space", () => {
    expect(parseDateTimeLoose("2026-12-04 14:30 +09:00")?.toISOString()).toBe(
      "2026-12-04T05:30:00.000Z"
    );
    expect(parseDateTimeLoose("2026-12-04 14:30 +0900")?.toISOString()).toBe(
      "2026-12-04T05:30:00.000Z"
    );
  });

  it("does not treat a spaced negative offset as a timezone", () => {
    expect(parseDateTimeLoose("2026-12-04 10:00 -11:00")).toBeNull();
  });

  it("rejects a spaced timezone offset outside the valid range", () => {
    expect(parseDateTimeLoose("2026-12-04 14:30 +24:00")).toBeNull();
    expect(parseDateTimeLoose("2026-12-04 14:30 +09:60")).toBeNull();
  });
});
