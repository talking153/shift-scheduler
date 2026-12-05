// Manager-facing fairness wording (OKR-3): whole shifts, not fractions. Within half a shift of the fair share reads as
// "about their fair share"; otherwise the deviation rounded to whole shifts, above or below.
export type FairnessRelation = { kind: 'about' } | { kind: 'above' | 'below'; count: number };

export function fairnessRelation(deviation: number): FairnessRelation {
  if (Math.abs(deviation) < 0.5) return { kind: 'about' };
  return { kind: deviation > 0 ? 'above' : 'below', count: Math.round(Math.abs(deviation)) };
}
