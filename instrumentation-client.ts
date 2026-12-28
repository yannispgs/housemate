/**
 * Runs in the browser before the app's own code.
 */
import { config } from "zod/v4/core";

// Zod tries `Function("")` once to know whether it may generate code. The
// Content-Security-Policy refuses it, Zod does without, but the browser
// reports a violation: a false alert on ordinary visits.
config({ jitless: true });
