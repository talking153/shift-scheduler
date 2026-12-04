// Pure, deterministic engine (AD-2). This entry must never import `highs`: HiGHS is reachable only through
// the './highs' entry, which only the solver worker and the Node fallback import (AD-15).
export const ENGINE_API_VERSION = 1;
