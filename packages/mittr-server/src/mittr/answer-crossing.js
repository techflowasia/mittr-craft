const OPENING_CHARS = 80;
const KEPT_CHARS = 2_000;
const REMEMBER_MS = 10 * 60_000;
const REMEMBERED_ANSWERS = 100;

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

export const createAnswerCrossing = ({ now = Date.now } = {}) => {
  const finished = [];
  const live = new Set();

  const forget = () => {
    const oldest = now() - REMEMBER_MS;
    while (finished.length > 0 && (finished[0].at < oldest || finished.length > REMEMBERED_ANSWERS)) finished.shift();
  };

  const openingsOfOthers = (sessionId) => {
    forget();
    return [...finished, ...live]
      .filter((answer) => answer.sessionId !== sessionId)
      .map((answer) => answer.text.trimStart())
      .filter((text) => text.length >= OPENING_CHARS);
  };

  const open = (sessionId) => {
    if (!sessionId) return null;
    const answer = { sessionId, text: '' };
    let state = 'pending';
    live.add(answer);

    const judge = (ended) => {
      const opening = answer.text.trimStart();
      if (!opening) return ended ? 'clean' : 'pending';
      const shared = openingsOfOthers(sessionId).some((other) => (opening.length <= other.length ? other.startsWith(opening) : opening.startsWith(other)));
      if (!shared) return 'clean';
      if (opening.length >= OPENING_CHARS) return 'crossed';
      return ended ? 'clean' : 'pending';
    };

    const take = ({ text, ended }) => {
      if (answer.text.length < KEPT_CHARS) answer.text = (answer.text + text).slice(0, KEPT_CHARS);
      if (state === 'pending') state = judge(ended);
      return state;
    };

    return {
      observe: (bytes) => take(readFrames(bytes)),
      observeAnswer: (body) => take({ ...readFrame(body), ended: true }),
      state: () => state,
      close({ keep }) {
        live.delete(answer);
        if (state === 'pending') state = 'clean';
        if (keep && state === 'clean' && answer.text.trimStart().length >= OPENING_CHARS) {
          finished.push({ sessionId, text: answer.text, at: now() });
          forget();
        }
      },
    };
  };

  return { open };
};
