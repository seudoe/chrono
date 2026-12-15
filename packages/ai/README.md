# @kalends/ai

The pure parts of the Assistant: tool definitions, system prompt, the agent loop and the rules for
what may change without a click. No network and no database here.

| Part                           | Where                                   |
| ------------------------------ | --------------------------------------- |
| Tools and argument checks      | `src/tools.ts`                          |
| System prompt (versioned)      | `src/prompt.ts`                         |
| Agent loop                     | `src/loop.ts`                           |
| Confirmation rules             | `src/policy.ts`                         |
| Model providers (Groq, Gemini) | `apps/backend/src/providers.ts`         |
| Running the tools              | `packages/app/src/data/assistant*.ts`   |
| Conversations                  | `packages/app/src/control/assistant.ts` |

## Tools the Assistant has

### Reading (run at once)

| Tool                 | What it does                                                     |
| -------------------- | ---------------------------------------------------------------- |
| `get_context`        | Now, the time zone, week start, working hours and today's counts |
| `search_items`       | Search by text and filters, such as `type:deadline due:<=+14d`   |
| `list_occurrences`   | Everything between two dates, repeating items expanded           |
| `get_item`           | One item with its reminders and links                            |
| `list_directories`   | The folders and what the Assistant may do in each                |
| `find_free_slots`    | Free time between two dates                                      |
| `get_busy`           | Merged busy times                                                |
| `check_conflicts`    | What overlaps a proposed time                                    |
| `get_attention_list` | Open items ranked by how pressing they are                       |
| `aggregate_time`     | Hours and counts by folder, tag, type or month                   |
| `get_tracker`        | A tracker, its linked items and how long since anything changed  |

### Changing

| Tool               | What it does                     |
| ------------------ | -------------------------------- |
| `create_item`      | Add one item                     |
| `update_item`      | Change an item or one occurrence |
| `move_item`        | Move an item to a folder         |
| `delete_item`      | Move an item to Trash            |
| `complete_item`    | Mark done or set another status  |
| `set_alerts`       | Replace the reminders on an item |
| `link_to_tracker`  | Link items to a tracker          |
| `create_directory` | Create a folder                  |
| `propose_plan`     | Several changes as one card      |

Every change shows as a card with Undo or Apply/Discard. Only a single new item in an existing folder
is applied without a click, and not when the turn has read text the user did not write, or when the
setting is "always ask". Large or destructive plans ask twice.

## What it cannot do

Change permissions, install or enable extensions, export data, sign in or out, read passwords or
keys, open attached files, or send anything anywhere. Folders can be hidden from it, or limited to
"see only" or "only when busy", in Settings under Assistant.

## Voice input

The microphone button (or `Ctrl/⌘+Shift+S`) records up to 90 seconds; Escape cancels. The server has
it written down by Groq `whisper-large-v3-turbo`, so it needs `GROQ_API_KEY`. The words go into the
message box and are sent only when you press send. Audio is not stored. Limit: `AI_DAILY_VOICE` (100).

## Limits

12 tool calls and 60 seconds per question, and 50 questions per person per day
(`AI_DAILY_ASSISTANT` on the server). Free provider plans also limit requests per minute; the server
then uses the next provider.

## Scripts

| Script           | What it does                 |
| ---------------- | ---------------------------- |
| `pnpm build`     | Build with tsup into `dist/` |
| `pnpm typecheck` | `tsc --noEmit`               |
| `pnpm lint`      | ESLint, zero warnings        |
| `pnpm test`      | Vitest with coverage         |
