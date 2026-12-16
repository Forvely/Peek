// Typed commitment: the block page keeps Continue locked until you type a set
// sentence or a reason of your own. Set on the options page.
export const TYPED_COMMITMENT_KEY = 'typedCommitment';

export type CommitmentMode = 'sentence' | 'reason';
export interface TypedCommitment {
  on: boolean;
  mode: CommitmentMode;
  sentence: string;
  minLength: number; // characters, for a reason
}

export const DEFAULT_SENTENCE =
  "I'm choosing to spend my time here instead of on what I planned.";
export const MIN_REASON = 10;
export const MAX_REASON = 200;
// Off by default, so updating doesn't add a hurdle nobody asked for.
export const DEFAULT_TYPED_COMMITMENT: TypedCommitment = {
  on: false,
  mode: 'sentence',
  sentence: DEFAULT_SENTENCE,
  minLength: 40,
};

// Spaces and line breaks don't count, so "a  b" and "a b" are the same text.
const squash = (text: string) => text.replace(/\s+/g, ' ').trim();

export function readTypedCommitment(value: unknown): TypedCommitment {
  const v = (value ?? {}) as Partial<TypedCommitment>;
  const sentence = typeof v.sentence === 'string' ? squash(v.sentence) : '';
  const length = Number(v.minLength);
  return {
    on: v.on === true,
    mode: v.mode === 'reason' ? 'reason' : 'sentence',
    sentence: sentence || DEFAULT_SENTENCE,
    minLength: Number.isFinite(length)
      ? Math.min(MAX_REASON, Math.max(MIN_REASON, Math.round(length / 10) * 10))
      : DEFAULT_TYPED_COMMITMENT.minLength,
  };
}

// Whether what was typed unlocks Continue.
export function commitmentMet(
  settings: TypedCommitment,
  typed: string,
): boolean {
  if (!settings.on) return true;
  return settings.mode === 'sentence'
    ? squash(typed) === settings.sentence
    : squash(typed).length >= settings.minLength;
}
