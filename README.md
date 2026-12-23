# Daybreak — daily personal journal and motivation

A multilingual, browser-local personal growth companion developed by Shara Fahmida Islam with AI-assisted development.

**Live app:** [Daybreak](https://daybreak-shara.convivialfoxglove2.chatgpt.site)

A personal growth companion with original morning and evening encouragement, mood-aware curated suggestions, a daily journal, and a checkable task plan. It is not a generative AI therapist; no external AI calls are made.

## Guided daily flow

The home screen recommends one next step based on time and completion, with explicit routine, task, and journal status badges. Named progress steps distinguish completed, skipped and current steps. Finishing the morning opens a confirmation; finishing or intentionally closing the day opens a calming recap and remembers the closed state. Unfinished tasks remain optional. Morning: mood and focus, task list, encouragement. Evening: review tasks, reflect, plan the next day, unwind. Each step displays progress and a specific next action, supports back and optional skip, and saves drafts locally for resuming. The independent Tasks, Talk, Journal and Reminders views remain available. Tasks opens directly from navigation or morning completion, supports today/tomorrow/date selection, adding, editing, checking, removing, and uses the same browser-local task records as the routines.

## Features
- Original daily morning encouragement/action and evening reflection prompt, in English, Bengali and Japanese.
- A mood-sensitive check-in and goal field that suggests an achievable next step.
- Write the next day's to-do list at bedtime (choose a target date if planning after midnight); the plan appears on that day and tasks can be added, completed or removed.
- A writing-first journal with autosave, date selection, editable past entries, optional reflection prompts, and a separate seven-day progress view. The same note is used in the evening routine; all personal content stays on the device.
- A multilingual curated conversation surface, matched to common feelings and goals, with a safety response for explicit self-harm language.
- Optional encrypted Web Push reminders once per local date for each chosen morning and evening hour. Anyone with authorized access can opt in by registering the device without a separate app account. No personal journal content is used in reminders.

## Technology
Vanilla JavaScript and CSS, Cloudflare Workers, D1/SQLite, Service Workers and RFC 8291/8292 encrypted Web Push. The Worker serves the small static app and manages opt-in notifications only. Browser storage is local and no sync is offered. A randomly generated per-device secret stays in browser storage; only its hash is held by the server. Scheduler capability, VAPID key and real subscriptions are never in source. The owner-authorized hourly tick checks each device's time zone and claims its local-date morning/night slot once to avoid duplicates. Provider acceptance does not guarantee that the OS displays a notification.

## Run and verify locally

Use Node.js 24+ and Python 3.10+.

```sh
npm install
npm test
```

The tests build the Worker, independently decrypt Web Push payloads, simulate the D1 database and delivery provider, and exercise the journal, task and routine UI. They do not contact real push providers or require API keys. To try the interface locally, run `npm run preview` and open http://localhost:8000 (notification delivery requires the hosted Worker).

For independent hosting, use a Cloudflare Worker with a D1 binding named DB, apply the migration in drizzle, serve over HTTPS, and configure an authorized scheduler. Replace the deployed app origin in the VAPID subject and browser setup link before hosting elsewhere. The public repository contains no live hosting configuration, customer data or credentials. The first deployment generates its own VAPID and scheduler secrets in D1; never commit or expose them. The scheduled endpoint requires X-Daybreak-Scheduler and does not expose visitor records. iPhone web notifications require installation to Home Screen and notification permission. The reminder screen detects unavailable embedded and iPhone browser contexts, links directly to setup, and shows confirmed subscription versus unavailable or off. Test only with fictional device registrations; real keys/data are generated server-side.

Original curated motivation is general support, not medical advice. For emergency or personal health concerns, contact local emergency services or qualified human support.
