import { buildGoalIntroText } from './create.js';
import { readObjective } from './objectives.js';
import { orderedPlanBlock } from './ordered-plan.js';
import { objectiveToSteer, withSteer } from './steer.js';
import { workingFolderLine } from './working-folder.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';

export { createSessionGoal } from './create.js';

export const steeredObjective = async (metadata: SessionMetadata | undefined, sessionId: string, prompt: string) => {
  const objective = await objectiveToSteer(metadata, readObjective, sessionId);
  return objective ? withSteer(objective, prompt, new Date()) : prompt;
};

export const goalReminderFor = (tokenBudget: number | null, directory: string, prompt: string) => (
  [buildGoalIntroText(tokenBudget), workingFolderLine(directory), orderedPlanBlock(prompt)].filter(Boolean).join('\n\n')
);
