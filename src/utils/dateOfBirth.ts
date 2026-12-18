/**
 * A date of birth is a calendar day, not a moment. It is stored (users/{uid}.dateOfBirth, in
 * milliseconds) as UTC midnight of that day and read back in UTC, so the web app, the mobile app and
 * the server (which runs in UTC and sends it to Stripe, Persona and Certn) all see the same day in
 * every time zone. Older values saved at local midnight in Canada fall on the same UTC day.
 *
 * Date pickers work in local time: show `dateOfBirthToLocalDate(value)` and save
 * `localDateToDateOfBirth(picked)`.
 */

export interface ICalendarDate {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const isUsable = (value?: number | null): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value !== 0;

/** The calendar day of a stored date of birth, or undefined when there is none. */
export const dateOfBirthToCalendarDate = (value?: number | null): ICalendarDate | undefined => {
  if (!isUsable(value)) return undefined;
  const d = new Date(value);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
};

/** The value to store for a calendar day. */
export const calendarDateToDateOfBirth = ({ year, month, day }: ICalendarDate): number =>
  Date.UTC(year, month - 1, day);

/** The day a local-time date picker returned (whatever its time of day), as the value to store. */
export const localDateToDateOfBirth = (date: Date): number =>
  Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());

/** A local-time Date at midnight of the stored day, for a date picker. Null when there is none. */
export const dateOfBirthToLocalDate = (value?: number | null): Date | null => {
  const day = dateOfBirthToCalendarDate(value);
  return day ? new Date(day.year, day.month - 1, day.day) : null;
};

/** YYYY-MM-DD, as Persona's birthdate field takes it. Empty when there is none. */
export const dateOfBirthIsoString = (value?: number | null): string => {
  const day = dateOfBirthToCalendarDate(value);
  if (!day) return '';
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
  return `${day.year}-${pad(day.month)}-${pad(day.day)}`;
};

/**
 * The stored day in words, such as "December 12, 1989" (or "Dec 12, 1989" with `short`). Built by
 * hand rather than with Intl, so it reads the same on every JavaScript engine. Empty when there is none.
 */
export const formatDateOfBirth = (value?: number | null, { short = false } = {}): string => {
  const day = dateOfBirthToCalendarDate(value);
  if (!day) return '';
  const month = MONTHS[day.month - 1];
  return `${short ? month.slice(0, 3) : month} ${day.day}, ${day.year}`;
};
