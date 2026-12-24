# Building our own warmup pool and placement panel

**Plan for the fork, based on revision `a0051075f400`.** Start with the built-in sandbox to verify warmup. For the first live pilot, use company-owned inboxes to measure where reviewed messages land. Keep client warmup off until we can enforce each customer's participation choices.

## What we need to own

The fork includes the scheduler, mail workers, verification logic and reporting. A new self-host [cannot join Warmbly Cloud's existing pool](./internal/app/poollink/service.go#L178). We supply the mailboxes and operate two groups with different jobs.

| Group | What it does | What we learn |
|---|---|---|
| Warmup pool | Participating mailboxes exchange diagnostic messages. Workers send and sync mail, and the receiving side verifies arrivals. | Can the system schedule, send, receive and account for an exchange? |
| Placement panel | Dedicated recipient mailboxes, called seeds, receive a reviewed message from a separate sender. | Which folder did each provider put that copy in? |

Marking a mailbox as a seed turns off warmup and excludes it from campaign sending. Keep the two groups separate. A placement result describes a particular delivery. It cannot establish a reputation improvement or predict where every customer's mail will land.

## 1. Verify the pool locally

Use a disposable development environment with Docker Compose, Go, Node and pnpm. The sandbox seeds an organization and can claim an instance. Keep it isolated from any database or Docker environment holding customer data.

Start the sandbox from the repository root.

```sh
make sandbox
```

The [sandbox](./docs/content/docs/development/sandbox.mdx) includes **20 simulated sender mailboxes and six simulated placement seeds**. Mailpit captures outbound mail, the simulator delivers it locally, and workers sync the recipients through Dovecot. There is no need to purchase mailboxes or configure an AI provider for this exercise.

| Open | Check |
|---|---|
| [Dashboard](http://localhost:5173) | Use the [sandbox sign-in](./docs/content/docs/development/sandbox.mdx#quick-start). Go to **Accounts → mailbox → Warmup** and choose an active participant. Record its current counts so seeded history cannot be mistaken for a new exchange. |
| [Admin](http://localhost:5174) | Under **Warmup → Pool**, inspect members and health. **Warmup → Seed panel** lists the separate placement recipients. |
| [Mailpit](http://localhost:18025) | Find a newly sent message between two simulated participants. Match the sender, recipient and time to the activity in the dashboard. |

**Pass condition.** Confirm a new send and a verified arrival on the receiving side. Pause the mailbox and verify that no new exchanges start for it. A message already accepted by the provider can still arrive. Verified warmup messages stay out of the unified inbox.

## 2. Enroll our own diagnostic mailboxes

Use an isolated instance for any live warmup trial. Only connect accounts whose owners explicitly authorize the behavior and whose providers allow it. Start with two eligible mailboxes we control to verify one exchange. A single mailbox has no partner.

1. Connect both accounts under **Accounts**. Confirm sending authorization, inbound sync, domain authentication and worker health. Leave both out of the seed panel.
2. Review the [participation controls](./docs/content/docs/guides/warmup.mdx#how-it-works) before starting. Starting from Off enables sending and receiving, which can include automated replies, read or flag changes and moves out of spam. Keep these experiments in the sandbox if the provider or owner has not approved them.
3. Open **Accounts → mailbox → Warmup → Start** for each approved participant. Check that at least one can send and the other can receive. A receive-only participant cannot reply. Both must have warmup active.
4. Check **Warmup** for available partners and seven-day verified arrivals. Use **Analytics** to compare sent, received and replied counts. **Pause** halts new exchanges while keeping the campaign sending ceiling. **Stop** also lifts that ceiling. Pause campaigns separately when all outreach must stop.

### If the pool appears empty

| Symptom | What to check |
|---|---|
| Admin reports `warmup_pools_missing` | [Migrations 000156 and 000424](./docs/content/docs/development/instance-health.mdx#warmup_pools_missing) create the Free (`free`), Regular (`premium`) and Premium (`top`) rows. Check the installation or restore. The Premium tier is unavailable with billing disabled. |
| No available partners | Check [eligibility](./internal/repository/pg_warmup.go#L1298), receive permission, pause state, seed status, health holds, routing exclusions and daily limits. The [scheduler](./internal/scheduler/warmup_scheduler.go#L193) caps volume at the number of eligible recipients. |
| A send appears without a verified arrival | Check the receiving worker, mailbox authorization and last successful sync. A queued task or a provider accepting a send does not establish receipt. |

## 3. Build a company-owned placement panel

For the first live pilot, provision **one authorized sender and six dedicated receiving mailboxes**. These are separate from the sandbox accounts. Use approved business accounts on domains we control, with receiving domains different from the sender's. The panel skips seeds on the sender's domain.

| Proposed recipients | Count | Reason |
|---|---:|---|
| Google Workspace | 2 | Observe business Gmail delivery |
| Microsoft 365 | 2 | Observe business Outlook delivery |
| Other providers used by our customers | 2 | Cover additional relevant mail hosts |

This is a starting sample. Show counts alongside provider names and avoid drawing broad conclusions from two observations.

1. Connect the recipients and confirm they sync. In **Admin → Warmup → Seed panel → Add seeds**, select only dedicated test accounts. The shared panel serves every workspace on the instance. For a workspace-only panel, use **Placement tests → Seed inboxes** instead.
2. In **Placement tests**, start a new test. Choose the separate sender and **Shared panel**, review a non-sensitive template and confirm the recipients and pace. Each copy is a real send that counts toward the sender's daily limit.
3. Record the first observed folder for each copy. Leave filtering and contacts unchanged. A dedicated panel allows up to 120 minutes per copy. Keep unobserved, failed and cancelled results separate from spam.

For example, if two copies go to Microsoft 365 and only one is observed in the inbox, report **one inbox, one unobserved** after the window closes. Check receiving sync before drawing conclusions. See [placement verdicts](./docs/content/docs/guides/placement-tests.mdx#what-a-test-measures) and [panel selection](./docs/content/docs/guides/placement-tests.mdx#seed-panels).

## 4. Decide when to invite customers

**Workspaces alone do not isolate warmup traffic.** The [current selector](./internal/tasks/email_task.go#L643) prefers eligible partners in other workspaces on the instance. After seven days, [eligible opening messages](./internal/tasks/warmup_content.go#L67) can use active campaign copy for [a share of new threads](./internal/models/warmup_own_copy.go#L11). Another participant may see that copy in their mailbox.

The following are proposed changes for the fork. Until they are in place, keep client warmup off or use separate installations for clients that require isolation.

- Default to private participation. Require separate, revocable permission from both sides for cross-workspace pairing.
- Disable campaign copy sharing by default. Keep automated actions intended to influence provider filtering out of the live diagnostic network.
- Record who authorized each mailbox, what they allowed and when they withdrew. Recheck permissions before dispatch and cancel pending exchanges on withdrawal.
- Verify isolation, suppression, provider limits and withdrawal with two controlled workspaces before inviting a customer. Review each provider's terms, including [Google's Workspace API user data policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy).

Start a private beta with consenting organizations only after those checks pass. Expand through approved provider partnerships where customer demand justifies more coverage. Track verified arrivals, unresolved deliveries, authentication failures and changes by provider over time. Keep these diagnostics separate from the [customer opportunity metrics](./PRODUCT_AUDIT.md).
