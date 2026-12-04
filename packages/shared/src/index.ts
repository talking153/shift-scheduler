// Shared contracts for every workspace. Story 1.2 adds the domain schemas; this is the scaffold seam.
import ruleSetIlV1 from '../rules/il-v1.json' with { type: 'json' };

export { ruleSetIlV1 };
export type RuleSet = typeof ruleSetIlV1;
