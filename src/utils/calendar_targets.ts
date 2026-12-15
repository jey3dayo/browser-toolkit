import type { CalendarRegistrationTarget } from "@/shared_types";

export const DEFAULT_CALENDAR_TARGETS: CalendarRegistrationTarget[] = [
  "google",
  "ics",
];

export function resolveCalendarTargets(
  value: unknown
): CalendarRegistrationTarget[] {
  if (!Array.isArray(value)) {
    return DEFAULT_CALENDAR_TARGETS;
  }
  const targets = new Set<CalendarRegistrationTarget>();
  for (const target of value) {
    if (target === "google" || target === "ics") {
      targets.add(target);
    }
  }
  return [...targets];
}
