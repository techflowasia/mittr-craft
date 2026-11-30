# Session defaults at creation

Creation resolves the configured default model and agent even without an initial prompt, warming directory configuration with the existing bounded selection-input helper. A promptless session receives that selection through the engine's switch-model and switch-agent operations. Creation returns the selected model and agent, so a subsequent send can reuse them without flags. Prompt dispatch continues through the existing selection and dispatch path.
