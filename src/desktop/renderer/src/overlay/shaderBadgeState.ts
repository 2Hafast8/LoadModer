export interface ShaderPackBadgeState {
  isRunning: boolean;
  isSelected: boolean;
  isPendingApply: boolean;
}

/**
 * Pure browser-safe badge resolver for ShaderSettingsPanel separating actual in-game state
 * (appliedPack / appliedEnabled) from unapplied UI draft selection (selectedPack / draftEnabled).
 */
export function resolveShaderPackBadgeState(
  packName: string,
  state: {
    appliedPack: string;
    appliedEnabled: boolean;
    selectedPack: string;
    draftEnabled: boolean;
  }
): ShaderPackBadgeState {
  const isSelected = state.selectedPack === packName;
  if (!packName) {
    const isRunning = !state.appliedEnabled || !state.appliedPack;
    const isPendingApply = isSelected && !isRunning && !state.draftEnabled;
    return { isRunning, isSelected, isPendingApply };
  }
  const isRunning = Boolean(state.appliedEnabled && state.appliedPack === packName);
  const isPendingApply = Boolean(
    isSelected && state.draftEnabled && (!state.appliedEnabled || state.appliedPack !== packName)
  );
  return { isRunning, isSelected, isPendingApply };
}
