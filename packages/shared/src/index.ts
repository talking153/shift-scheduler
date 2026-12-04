// Shared contracts for every workspace: domain schemas and the cited labor-rule set.
import rawIlV1 from '../rules/il-v1.json' with { type: 'json' };
import { RuleSet } from './schemas';

export * from './schemas';
export * from './codes';

/** The il-v1 rule set, validated at load: a broken rule file fails fast instead of reaching the engine. */
export const ruleSetIlV1: RuleSet = RuleSet.parse(rawIlV1);
