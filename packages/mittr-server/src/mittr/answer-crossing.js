const OPENING_CHARS = 80;
const WHOLE_ANSWER_CHARS = 40;
const KEPT_CHARS = 8_000;
const REMEMBER_MS = 10 * 60_000;
const REMEMBERED_ANSWERS = 100;
const WINDOW_STEP = 40;
const QUOTED_CHARS = 400;
const CROSSING_MS = 2 * 60 * 60_000;
const REMEMBERED_CROSSINGS = 50;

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
  for (let start = 0; start + OPENING_CHARS <= answer.text.length; start += WINDOW_STEP) {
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

  const forget = () => {
    const oldest = now() - REMEMBER_MS;
    while (finished.length > 0 && (finished[0].at < oldest || finished.length > REMEMBERED_ANSWERS)) finished.shift();
    const oldestCrossing = now() - CROSSING_MS;
    while (crossings.length > 0 && (crossings[0].at < oldestCrossing || crossings.length > REMEMBERED_CROSSINGS)) crossings.shift();
  };

  const othersOf = (sessionId) => {
    forget();
    return [...finished, ...live].filter((answer) => answer.sessionId !== sessionId && answer.text.trimStart().length >= OPENING_CHARS);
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
    live.add(answer);

    const judge = (ended) => {
      const opening = answer.text.trimStart();
      if (!opening) return ended ? 'clean' : 'pending';
      const probe = opening.slice(0, OPENING_CHARS);
      const shared = othersOf(sessionId).some((other) => other.text.includes(probe));
      if (!shared) return 'clean';
      if (probe.length >= OPENING_CHARS || (ended && probe.length >= WHOLE_ANSWER_CHARS)) return 'crossed';
      return ended ? 'clean' : 'pending';
    };

    const take = ({ text, ended }) => {
      if (text && answer.text.length < KEPT_CHARS) {
        answer.text = (answer.text + text).slice(0, KEPT_CHARS);
        answer.marks.push({ end: answer.text.length, at: now() });
      }
      if (state === 'pending') state = judge(ended);
      return state;
    };

    return {
      observe: (bytes) => take(readFrames(bytes)),
      observeAnswer: (body) => take({ ...readFrame(body), ended: true }),
      state: () => state,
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

  return { open, takeCrossings };
};
