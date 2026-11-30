const OBJECT = '(?! (?:the|a|an|my|all|it|them|this|that|any|every)\\b)';

const STOPS = [
  new RegExp(`\\bI (?:had|have) to stop\\b${OBJECT}`, 'i'),
  /\bI stopped (?:at|here|before|after|because|working)\b/i,
  /\bstopping here\b/i,
  /\b(?:I|we) (?:cannot|can't|could not|couldn't|am unable to|was unable to) (?:continue|proceed|go on|make progress|finish)\b/i,
  /\b(?:made|making) no (?:progress|commits?)\b/i,
  /\bno progress\b/i,
  /^\W*blocked\b/i,
  /\bI(?:'m| am) blocked\b/i,
  /\bblocked (?:on|by|before)\b/i,
];

const NOTHING_BLOCKS = /\b(?:nothing|none|no blockers?|not blocked|unblocked)\b/i;

const DEFERRALS = [
  /\bI(?:['’]ll| will) continue\b/i,
  /\bnext I will\b/i,
  /\bwill resume\b/i,
  /\bto cover next\b/i,
  /\bonce\b[^.!?\n]{1,120}\breturns\b/i,
  /จะทำต่อ|ต่อไปจะ/,
];

const SENTENCE_CHARS = 200;

const textOf = (record) => (Array.isArray(record?.content) ? record.content : [])
  .filter((part) => part?.type === 'text' && typeof part.text === 'string')
  .map((part) => part.text)
  .join('\n')
  .trim();

const sentencesOf = (text) => text
  .split('\n')
  .flatMap((line) => line.split(/(?<=[.!?])\s+/))
  .map((sentence) => sentence.trim())
  .filter(Boolean);

export const stopStatement = (records) => {
  const report = [...records].reverse().map(textOf).find(Boolean);
  if (!report) return null;
  const sentence = sentencesOf(report).find((candidate) => STOPS.some((pattern) => pattern.test(candidate)) && !NOTHING_BLOCKS.test(candidate));
  return sentence ? sentence.slice(0, SENTENCE_CHARS) : null;
};

export const deferralStatement = (records) => {
  const report = [...records].reverse().map(textOf).find(Boolean);
  if (!report) return null;
  const sentence = sentencesOf(report).find((candidate) => DEFERRALS.some((pattern) => pattern.test(candidate)));
  return sentence ? sentence.slice(0, SENTENCE_CHARS) : null;
};
