/** Dates, time limits, amounts and percentages found in a clause. */
import { back, mapped, type Span } from './text.ts';

export interface Fact { type: 'date' | 'duration' | 'amount' | 'percent'; span: Span; date?: string }

const MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'ابان', 'اذر', 'دی', 'بهمن', 'اسفند'];
const UNIT = 'روز|هفته|ماه|سال|ساعت';
const COUNT = 'یک|دو|سه|چهار|پنج|شش|هفت|هشت|نه|ده|پانزده|بیست|سی|چهل و پنج|چهل|شصت|نود';
const PATTERNS = {
  written: new RegExp(`(?<![\\d/])(\\d{1,2}) ?(?:ام )?(${MONTHS.join('|')})(?: ?ماه)?(?: سال)? (1[34]\\d\\d)(?!\\d)`, 'g'),
  numeric: /(?<![\d/.-])(\d{4})([/.-])(\d{1,2})\2(\d{1,2})(?![\d/])/g,
  duration: new RegExp(`(?<![\\p{L}\\d.,/])(?:(?:ظرف|حداکثر|حداقل|تا|پس از|به مدت|مدت|هر|طی)(?: مدت)? )*(?:\\d{1,3}|${COUNT})(?: ?\\([^)]{1,12}\\))? (?:${UNIT})(?: کاری| تقویمی| شمسی)?(?!\\p{L})|(?<!\\p{L})(?:within |at least |up to )?\\d{1,3} (?:business |working |calendar )?(?:days?|weeks?|months?|years?|hours?)(?!\\p{L})`, 'gu'),
  amount: /(?<![\p{L}\d.,/])\d+(?:[.,/]\d+)*(?: (?:هزار|میلیون|میلیارد))?(?: و \d+(?:[.,]\d+)* (?:هزار|میلیون))? ?(?:تومان|تومن|ریال|دلار|یورو|درهم)(?!\p{L})|(?:usd|eur|\$|€) ?\d+(?:[.,]\d+)*/gu,
  percent: /\d+(?:[.,/]\d+)? ?(?:%|درصد)(?!\p{L})|%\d+(?:\.\d+)?/gu,
};

const div = (a: number, b: number) => Math.floor(a / b);
/** Jalali to Gregorian as YYYY-MM-DD, or null when there is no such day. */
export function fromJalali(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > (month <= 6 ? 31 : 30)) return null;
  const y = year - 979;
  const days = 365 * y + div(y, 33) * 8 + div((y % 33) + 3, 4) + (month <= 7 ? (month - 1) * 31 : (month - 7) * 30 + 186) + day - 1;
  const date = new Date(Date.UTC(1600, 2, 20) + days * 86_400_000);
  const check = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', { timeZone: 'UTC', day: 'numeric' }).format(date);
  return Number.parseInt(check, 10) === day ? date.toISOString().slice(0, 10) : null; // refuses 30 Esfand of a common year
}
function fromParts(year: number, month: number, day: number): string | null {
  if (year >= 1300 && year < 1500) return fromJalali(year, month, day);
  if (year < 1900 || year > 2100) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : null;
}

export function facts(text: string): Fact[] {
  const map = mapped(text);
  const found: (Fact & { at: number; end: number })[] = [];
  const add = (type: Fact['type'], match: RegExpExecArray, date?: string) => {
    const end = match.index + match[0].trimEnd().length;
    if (found.some((f) => match.index < f.end && end > f.at)) return;
    found.push({ type, span: back(map, match.index, end), at: match.index, end, ...(date && { date }) });
  };
  for (const m of map.text.matchAll(PATTERNS.written)) {
    const date = fromJalali(Number(m[3]), MONTHS.indexOf(m[2]!) + 1, Number(m[1]));
    if (date) add('date', m, date);
  }
  for (const m of map.text.matchAll(PATTERNS.numeric)) {
    const date = fromParts(Number(m[1]), Number(m[3]), Number(m[4]));
    if (date) add('date', m, date);
  }
  for (const type of ['amount', 'percent', 'duration'] as const) for (const m of map.text.matchAll(PATTERNS[type])) add(type, m);
  return found.sort((a, b) => a.at - b.at).map(({ at: _at, end: _end, ...fact }) => fact);
}

const escape = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\r?\n/g, '\\n');
/** Lines of a calendar file hold at most 75 bytes. */
function fold(line: string): string {
  const size = (s: string) => new TextEncoder().encode(s).length;
  let out = '';
  let width = 0;
  for (const char of line) {
    if (width + size(char) > 73) { out += '\r\n '; width = 1; }
    out += char;
    width += size(char);
  }
  return out;
}
export function calendar(events: { id: string; date: string; title: string; note: string }[], stamp: Date): string {
  const time = `${stamp.toISOString().slice(0, 19).replace(/[-:]/g, '')}Z`;
  const lines = events.flatMap((e) => {
    const next = new Date(Date.parse(e.date) + 86_400_000).toISOString().slice(0, 10);
    return ['BEGIN:VEVENT', `UID:${e.id}@sanad`, `DTSTAMP:${time}`, `DTSTART;VALUE=DATE:${e.date.replaceAll('-', '')}`, `DTEND;VALUE=DATE:${next.replaceAll('-', '')}`,
      `SUMMARY:${escape(e.title)}`, `DESCRIPTION:${escape(e.note)}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Reminder', 'TRIGGER:-P3D', 'END:VALARM', 'END:VEVENT'];
  });
  return `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sanad//EN', ...lines, 'END:VCALENDAR'].map(fold).join('\r\n')}\r\n`;
}
