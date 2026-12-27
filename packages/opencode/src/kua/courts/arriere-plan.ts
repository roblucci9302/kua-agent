// kua_change: textes courts de Kua (voir ../demande-legere.ts). Les consignes du bac et le champ `personal_files` ne
// sont pas touchés ; la phrase contre `&` et `nohup` est celle de Kilo.
import type { Courts } from "../demande-legere"

const FOND = `Run and manage long-running background processes.

- \`start\`: a process that must keep running after this call (dev server, file watcher, local service). Returns at once.
- \`monitor\`: runs a command and returns its output as it arrives; prefer it to \`start\` plus repeated \`logs\` for a build, test run or deploy.
- \`list\` (this session), \`status\`, \`logs\` (retained tail), \`stop\` (with child processes), \`restart\` (same command and lifetime).
Pass \`id\` only to status, logs, stop and restart; never invent one.

Never use this tool for sleeps, timers, delays or polling loops. Outside a session goal, wait with a blocking shell command and a higher \`timeout\`; in a goal, use \`schedule_wakeup\` or \`cron_create\` (a blocking sleep makes the goal loop spin).

Do not use the shell tool with \`&\`, \`nohup\`, \`disown\`, \`setsid\`, \`Start-Process\`, or similar backgrounding patterns. Processes started with this tool are tracked and shown in the CLI sidebar.

monitor: \`lines\` (default 200, 1..1000) and \`timeout\` in ms (default 120000, 5000..600000). It stops when the process exits; reaching a cap leaves the process running (session lifetime), follow up with its \`id\`.

Goals: \`monitor\` blocks the goal turn until the process stops; a non-terminal \`start\` suspends the goal until exit. To wait for a deploy, build or CI, schedule the wait: do not explore, search or poll, and do not report blocked because no deploy is visible.

Lifetime of \`start\`: by default it ends with the session, a session group switch, or when Kua exits. \`inherit: true\` (subagents only) hands it to the parent session; \`persistent: true\` survives session closure and Kua shutdown, visible from every session. Not both.

Readiness: \`ready.pattern\` (a recognizable output line) or \`ready.port\` (a TCP port); omit if unknown.`

export const ARRIERE_PLAN: Courts = {
  background_process: {
    entier: ["20bf08e29c35", FOND],
    champs: {
      "81c31e7e6299": "For start and monitor: the command.",
      dcfb78e684df: "For start and monitor. Default: project directory.",
      "1247f4dac882": "monitor only",
      "3696a2685176": "monitor only, in ms",
      "6423769f891e": "Subagents only: hand the process to the parent session.",
    },
  },
}
