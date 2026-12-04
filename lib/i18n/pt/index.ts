// All Portuguese texts, merged. Each area keeps its own file so they can be edited independently.
// Check coverage with: node scripts/i18n-check.mjs
import { PT_CORE } from "./core";
import { PT_HOME } from "./home";
import { PT_FIELD } from "./field";
import { PT_TASKS } from "./tasks";
import { PT_RECORDS } from "./records";
import { PT_SITE } from "./site";
import { PT_MINUTES } from "./minutes";
import { PT_SCHEDULE } from "./schedule";
import { PT_BUDGET } from "./budget";

export const PT: Record<string, string> = { ...PT_BUDGET, ...PT_SCHEDULE, ...PT_MINUTES, ...PT_SITE, ...PT_RECORDS, ...PT_TASKS, ...PT_FIELD, ...PT_HOME, ...PT_CORE };
