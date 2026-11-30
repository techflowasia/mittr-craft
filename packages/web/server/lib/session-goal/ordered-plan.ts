const STEP_LIMIT = 40;
const STEP_CHARS = 200;

const NUMBERED = /^\s*\d{1,3}[.)]\s+(\S.*)$/;
const LABELLED = /^\s*(?:[-*]\s+)?(?:\[[ xX]\]\s+)?((?:[A-Z]{1,3}|Step\s?)\d{1,3}[A-Za-z]?\b.*)$/;
const TASK_LINE = /^\s*[-*]\s+\[[ xX]\]\s+(\S.*)$/;

const stepOf = (line: string) => {
  const match = NUMBERED.exec(line) ?? LABELLED.exec(line) ?? TASK_LINE.exec(line);
  return match?.[1]?.trim().slice(0, STEP_CHARS) ?? null;
};

const continuesList = (line: string) => line.trim() === '' || /^\s/.test(line);

export const orderedSteps = (objective: string) => {
  let run: string[] = [];
  for (const line of objective.split('\n')) {
    const step = stepOf(line);
    if (step) {
      run.push(step);
      continue;
    }
    if (continuesList(line)) continue;
    if (run.length >= 2) break;
    run = [];
  }
  return run.length >= 2 ? run.slice(0, STEP_LIMIT) : [];
};

export const orderedPlanBlock = (objective: string) => {
  const steps = orderedSteps(objective);
  if (steps.length === 0) return '';
  return [
    'Ordered plan from the objective. Work through it in this order: the next step is the first one in this list that is not yet done and verified, not the first unticked line of a task file and not the step a file happens to list first.',
    ...steps.map((step, index) => `${index + 1}. ${step}`),
  ].join('\n');
};
