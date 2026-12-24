/**
 * Pure Domain: Smart Calendar & RFC 5545 .ics Exporter.
 */

export interface CalendarEvent {
  id: string;
  title: string;
  mediaType: string;
  at: string; // ISO timestamp
  label: string;
  kind: "release" | "session" | "completed";
  completed?: boolean;
  approximate?: boolean;
  userMediaId?: string | null;
}

function formatIcsUtc(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "20260101T000000Z";
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function escapeIcs(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export function buildIcsCalendar(events: CalendarEvent[], calendarName = "MLocker Calendar"): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MLocker//Personal Media Archive//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeIcs(calendarName)}`,
  ];

  for (const ev of events) {
    if (!ev.at) continue;
    const start = formatIcsUtc(ev.at);
    const endDate = new Date(Date.parse(ev.at) + 60 * 60 * 1000);
    const end = Number.isNaN(endDate.getTime()) ? start : formatIcsUtc(endDate.toISOString());
    const uid = `${ev.id.replace(/[^A-Za-z0-9_-]/g, "")}@mlocker.local`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${formatIcsUtc(new Date().toISOString())}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${escapeIcs(`${ev.title} — ${ev.label}`)}`,
      `DESCRIPTION:${escapeIcs(`Category: ${ev.mediaType} (${ev.kind})`)}`,
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}

export function groupEventsByDay(events: CalendarEvent[], timeZone = "UTC"): Record<string, CalendarEvent[]> {
  const map: Record<string, CalendarEvent[]> = {};
  for (const ev of events) {
    const d = new Date(ev.at);
    if (Number.isNaN(d.getTime())) continue;
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const key = `${get("year")}-${get("month")}-${get("day")}`;
    (map[key] ??= []).push(ev);
  }
  for (const k of Object.keys(map)) {
    map[k].sort((a, b) => a.at.localeCompare(b.at));
  }
  return map;
}
