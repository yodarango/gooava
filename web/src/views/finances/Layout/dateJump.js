const MONTHS = [
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
];

// Interpret missing parts relative to today and validate instead of letting Date roll
// February 30 into March. Numeric dates use US month/day order.
export function parseJumpDate(value, now = new Date()) {
  const input = value.trim().toLowerCase();
  if (!input) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const relative = { today: 0, tomorrow: 1, yesterday: -1 };
  if (Object.hasOwn(relative, input)) {
    today.setDate(today.getDate() + relative[input]);
    return today;
  }

  const clean = input.replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/,/g, " ");
  let year = today.getFullYear();
  let month = today.getMonth() + 1;
  let day;
  const parseYear = (text) => text.length === 2 ? 2000 + Number(text) : Number(text);
  let match;

  if ((match = clean.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) {
    [, year, month, day] = match.map(Number);
  } else if ((match = clean.match(/^(\d{1,2})\s*[-/.\s]\s*(\d{1,2})(?:\s*[-/.\s]\s*(\d{2}|\d{4}))?$/))) {
    month = Number(match[1]);
    day = Number(match[2]);
    if (match[3]) year = parseYear(match[3]);
  } else if ((match = clean.match(/^(\d{1,2})$/))) {
    day = Number(match[1]);
  } else {
    const parts = clean.replace(/[-/.]/g, " ").trim().split(/\s+/);
    if (parts.length < 2 || parts.length > 3) return null;
    const monthIndex = parts.findIndex((part) => /^[a-z]+$/.test(part));
    if (monthIndex < 0 || monthIndex > 1) return null;
    const name = parts[monthIndex];
    const found = MONTHS.findIndex((item) => name.length >= 3 && item.startsWith(name));
    const dayText = parts[monthIndex === 0 ? 1 : 0];
    if (found < 0 || !/^\d{1,2}$/.test(dayText)) return null;
    month = found + 1;
    day = Number(dayText);
    if (parts.length === 3) {
      if (!/^(\d{2}|\d{4})$/.test(parts[2])) return null;
      year = parseYear(parts[2]);
    }
  }

  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date : null;
}

export function jumpMonthOffset(date, now = new Date()) {
  return (date.getFullYear() - now.getFullYear()) * 12 + date.getMonth() - now.getMonth();
}