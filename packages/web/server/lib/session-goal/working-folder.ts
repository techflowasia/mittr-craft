export const workingFolderLine = (directory: string) => (directory
  ? `Working folder for this goal: ${directory}. Run every command there and point git at it (git -C ${directory}). A repository named anywhere else in this conversation is other work, not this goal's.`
  : '');
