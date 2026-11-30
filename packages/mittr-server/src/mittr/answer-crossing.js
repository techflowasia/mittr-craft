import { createHash } from 'node:crypto';

const OPENING_CHARS = 80;
const WHOLE_ANSWER_CHARS = 40;
const KEPT_CHARS = 8_000;
const REMEMBER_MS = 10 * 60_000;
const REMEMBERED_ANSWERS = 100;
const WINDOW_STEP = 1;
const QUOTED_CHARS = 400;
const CROSSING_MS = 2 * 60 * 60_000;
const REMEMBERED_CROSSINGS = 50;
const MESSAGE_WINDOW_MS = 30_000;
const REMEMBERED_MESSAGES = 1_000;
const ANCHOR_CHARS = 16;

const sharesRun = (answer, other) => {
  if (other.indexedText !== other.text) {
    other.indexedText = other.text;
    other.anchors = new Set();
    for (let at = 0; at + ANCHOR_CHARS <= other.text.length; at += 1) other.anchors.add(other.text.slice(at, at + ANCHOR_CHARS));
  }
  for (let start = 0; start + OPENING_CHARS <= answer.text.length; start += 1) {
    if (!other.anchors.has(answer.text.slice(start, start + ANCHOR_CHARS))) continue;
    if (other.text.includes(answer.text.slice(start, start + OPENING_CHARS))) return start;
  }
  return -1;
};

const parsedOrNull = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const readFrame = (frame) => {
  let text = '';
  let ended = Boolean(frame?.error);
  for (const choice of Array.isArray(frame?.choices) ? frame.choices : []) {
    const delta = choice?.delta ?? choice?.message;
    if (typeof delta?.content === 'string') text += delta.content;
    if (Array.isArray(delta?.tool_calls) && delta.tool_calls.length > 0) ended = true;
    if (choice?.finish_reason != null) ended = true;
  }
  return { text, ended };
};

const readFrames = (bytes) => {
  let text = '';
  let ended = false;
  for (const line of Buffer.from(bytes).toString('utf8').split('\n')) {
    if (!line.startsWith('data:')) continue;
    const payload = line.slice(5).trim();
    const read = payload === '[DONE]' ? { text: '', ended: true } : readFrame(parsedOrNull(payload));
    text += read.text;
    ended ||= read.ended;
  }
  return { text, ended };
};

const timeAt = (answer, offset) => (answer.marks.find((mark) => mark.end > offset) ?? answer.marks.at(-1))?.at ?? Infinity;

const receivedRun = (answer, other) => {
  const first = sharesRun(answer, other);
  if (first === -1) return null;
  for (let start = first; start + OPENING_CHARS <= answer.text.length; start += WINDOW_STEP) {
    const window = answer.text.slice(start, start + OPENING_CHARS);
    const found = other.text.indexOf(window);
    if (found === -1) continue;
    if (timeAt(other, found) >= timeAt(answer, start)) return null;
    let from = start;
    let to = start + OPENING_CHARS;
    while (from > 0 && from - start + found > 0 && answer.text[from - 1] === other.text[from - 1 - start + found]) from -= 1;
    while (to < answer.text.length && answer.text[to] === other.text[to - start + found]) to += 1;
    return answer.text.slice(from, Math.min(to, from + QUOTED_CHARS)).trim();
  }
  return null;
};

export const createAnswerCrossing = ({ now = Date.now } = {}) => {
  const finished = [];
  const live = new Set();
  const crossings = [];
  const messages = new Map();

  const forget = () => {
    const oldest = now() - REMEMBER_MS;
    while (finished.length > 0 && (finished[0].at < oldest || finished.length > REMEMBERED_ANSWERS)) finished.shift();
    const oldestCrossing = now() - CROSSING_MS;
    while (crossings.length > 0 && (crossings[0].at < oldestCrossing || crossings.length > REMEMBERED_CROSSINGS)) crossings.shift();
  };

  const othersOf = (sessionId) => {
    forget();
    return [...finished, ...live].filter((answer) => !answer.crossed && answer.sessionId !== sessionId && answer.text.trimStart().length >= OPENING_CHARS);
  };

  const recordReceived = (answer) => {
    for (const other of othersOf(answer.sessionId)) {
      const text = receivedRun(answer, other);
      if (!text) continue;
      crossings.push({ sessionId: answer.sessionId, from: other.sessionId, text, at: now() });
      return;
    }
  };

  const open = (sessionId) => {
    if (!sessionId) return null;
    const answer = { sessionId, text: '', marks: [] };
    let state = 'pending';
    let from = null;
    live.add(answer);

    const judge = (ended) => {
      const opening = answer.text.trimStart();
      if (!opening) return ended ? 'clean' : 'pending';
      const probe = opening.slice(0, OPENING_CHARS);
      const others = othersOf(sessionId);
      for (const other of others) {
        const start = sharesRun(answer, other);
        if (start !== -1) {
          const text = answer.text.slice(start, start + OPENING_CHARS);
          from = other.sessionId;
          answer.crossed = true;
          crossings.push({ sessionId, from, text: answer.text.slice(start, start + QUOTED_CHARS), at: now() });
          forget();
          return 'crossed';
        }
      }
      const shared = others.find((other) => other.text.includes(probe));
      if (!shared) return 'clean';
      if (probe.length >= OPENING_CHARS || (ended && probe.length >= WHOLE_ANSWER_CHARS)) {
        from = shared.sessionId;
        answer.crossed = true;
        return 'crossed';
      }
      return ended ? 'clean' : 'pending';
    };

    const take = ({ text, ended }) => {
      if (text) {
        answer.text += text;
        answer.marks.push({ end: answer.text.length, at: now() });
      }
      if (state !== 'crossed') state = judge(ended);
      const removed = Math.max(0, answer.text.length - KEPT_CHARS);
      if (removed > 0) {
        answer.text = answer.text.slice(removed);
        answer.marks = answer.marks.map((mark) => ({ ...mark, end: mark.end - removed })).filter((mark) => mark.end > 0);
      }
      return state;
    };

    return {
      observe: (bytes) => take(readFrames(bytes)),
      observeAnswer: (body) => take({ ...readFrame(body), ended: true }),
      state: () => state,
      from: () => from,
      close() {
        if (!live.delete(answer)) return;
        if (state === 'pending') state = 'clean';
        if (state !== 'clean' || answer.text.trimStart().length < OPENING_CHARS) return;
        recordReceived(answer);
        finished.push({ ...answer, at: now() });
        forget();
      },
    };
  };

  const takeCrossings = (sessionId) => {
    forget();
    const taken = crossings.filter((crossing) => crossing.sessionId === sessionId);
    if (taken.length > 0) crossings.splice(0, crossings.length, ...crossings.filter((crossing) => crossing.sessionId !== sessionId));
    return taken;
  };

  const observeMessage = (sessionId, history) => {
    if (!sessionId || !Array.isArray(history)) return null;
    const message = history.at(-1);
    if (message?.role !== 'user') return null;
    const content = message.content;
    if (!(typeof content === 'string' && content.trim()) && !(Array.isArray(content) && content.length > 0)) return null;
    const at = now();
    for (const [id, entry] of messages) if (at - entry.at > MESSAGE_WINDOW_MS) messages.delete(id);
    const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex');
    const other = [...messages].find(([id, entry]) => id !== sessionId && entry.hash === hash);
    messages.delete(sessionId);
    messages.set(sessionId, { hash, at });
    if (messages.size > REMEMBERED_MESSAGES) messages.delete(messages.keys().next().value);
    return other ? { sessionId, from: other[0], at } : null;
  };

  return { open, takeCrossings, observeMessage };
};
