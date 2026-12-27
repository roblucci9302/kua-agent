// kua_change: textes courts de Kua (voir ../demande-legere.ts) : réveils et tâches récurrentes.
import type { Courts } from "../demande-legere"

const CRON = `Schedule a task that resumes this session with your \`prompt\` when due. Use it for work repeating on a wall-clock schedule (periodic check, reminder) instead of chaining \`schedule_wakeup\`; for a single future point prefer \`schedule_wakeup\`.

Give exactly one of:
- \`cron\`: 5 fields, \`minute hour day-of-month month day-of-week\` (\`0 9 * * 1-5\`). Smallest interval: one minute; to watch faster, use the \`background_process\` \`monitor\` action.
- \`when\`: one-shot ISO-8601 date-time; with \`Z\` or an offset it is absolute, otherwise host local time.
- \`delay\`: one-shot relative span, \`30s\`, \`5m\`, \`2h\`, \`1d\` (bare number: seconds; 10-second minimum).

Limits: at most 10 tasks per session (\`cron_delete\` one when full). A task expires seven days after creation: a \`cron\` whose next fire is past that is rejected, a \`when\` or \`delay\` past it is clamped. Tasks fire between turns, when the session is idle; missed fires are not replayed; fire times have a small jitter.

Goals: a task suspends the session goal until it fires (every time, for a recurring one). To wait for a deploy, build, CI job or other time-based event, schedule it at once: do not explore, search or poll first, and do not report blocked because no deploy is visible.

The result gives the task \`id\` (keep it), next fire time and countdown.`

const LISTE = `List this session's scheduled tasks (id, schedule, next fire time, prompt), e.g. to find an id for \`cron_delete\`. In a session goal, an awaited task suspends the goal until it fires; a goal's tasks are cancelled when it completes, blocks or is cleared. Never use it to poll while waiting.`

const SUPPRIMER = `Delete a scheduled task of this session, recurring or one-shot, by its id (from \`cron_list\`). Deleting an id already gone is harmless. In a session goal, deleting the awaited task resumes the goal, or settles it with a reason the user can read.`

const REVEIL = `Schedule one wakeup that resumes this session with your \`prompt\`, when you cannot keep the turn open: a build, deploy or CI window, or a later check on something slow. Not for short waits (run a blocking shell command with a higher \`timeout\`), anything within seconds, or repetition (use \`cron_create\`).

Give exactly one of \`when\` (ISO-8601; with \`Z\` or an offset it is absolute, otherwise host local time) or \`delay\` (\`30s\`, \`5m\`, \`2h\`, \`1d\`; bare number: seconds). Under 10 seconds is raised to 10; beyond 7 days is clamped to 7 days (the result says so); a past time is rejected. A session holds at most 10 pending wakeups (\`cancel_wakeup\` one when full).

Goals: a wakeup suspends the session goal until it fires. Waiting is normal progress, not a blocker: to wait for a deploy, build or CI, call this tool immediately instead of exploring, searching or polling, and do not report blocked because no deploy is visible.

The result gives the wakeup \`id\`, due time and delay.`

const ANNULER = `List or cancel this session's wakeups: action "list" (id, due time, reason or prompt), then "cancel" with the id. Cancelling a wakeup already gone or already fired is a harmless no-op. Never use it to poll while waiting. In a session goal, cancelling the awaited wakeup resumes the goal, or settles it with a reason the user can read.`

export const PROGRAMMATION: Courts = {
  cron_create: {
    entier: ["5e044fbed1a8", CRON],
    champs: {
      "258d9455b84e": "5-field cron expression.",
      cd71bcebb2cc: "One-shot ISO-8601 date-time.",
      b19da06482b8: "One-shot relative span.",
    },
  },
  cron_list: { entier: ["b7ccd395d6a9", LISTE] },
  cron_delete: { entier: ["f62f0431a382", SUPPRIMER] },
  schedule_wakeup: {
    entier: ["6adb55fdf361", REVEIL],
    champs: { a137bbe4c0a2: "Relative span from now.", "082608a563a4": "Absolute ISO-8601 date-time." },
  },
  cancel_wakeup: { entier: ["9b9ab1b9bfb0", ANNULER] },
}
