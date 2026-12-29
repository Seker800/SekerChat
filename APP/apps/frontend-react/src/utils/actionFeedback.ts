// The mounted workspace owns feedback. Work that finishes after sign-out is silent.
export type ActionCue = 'upload' | 'error' | 'checkIn';
type Listener = (cue: ActionCue, groupId?: string) => void;
let listener: Listener | undefined;

export function bindActionFeedback(next: Listener) {
  listener = next;
  return () => {
    if (listener === next) listener = undefined;
  };
}

export function actionFeedback(cue: ActionCue, groupId?: string) {
  listener?.(cue, groupId);
}
