const NEEDS_LINE = /^\W*needs from (?:the )?user\W*?[:\-–]\s*(.+)$/im;
const NOTHING = /^(?:nothing|none|no|n\/a)\b/i;
const REASON_CHARS = 200;

export const needsFromUser = (report: string) => {
  const text = NEEDS_LINE.exec(report)?.[1]?.replace(/^[\s*_]+|[\s*_]+$/g, '') ?? '';
  if (!text || NOTHING.test(text)) return null;
  return `needs from you: ${text}`.slice(0, REASON_CHARS);
};
