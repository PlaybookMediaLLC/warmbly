<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-light.svg">
    <img src="docs/assets/logo-dark.svg" alt="Warmbly" width="540">
  </picture>

  <p>The open-source agentic cold email and warmup platform.</p>

  <p>
    <a href="https://dc.warmbly.com"><img src="https://img.shields.io/badge/Discord-5865F2?logo=discord&logoColor=white&style=flat-square" alt="Discord" /></a>
    <a href="https://x.com/WarmblyHQ"><img src="https://img.shields.io/badge/Follow%20on%20X-000000?logo=x&logoColor=white&style=flat-square" alt="Follow @WarmblyHQ on X" /></a>
    <a href="https://www.linkedin.com/company/warmbly/"><img src="https://img.shields.io/badge/LinkedIn-0A66C2?logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yMC40NDcgMjAuNDUyaC0zLjU1NHYtNS41NjljMC0xLjMyOC0uMDI3LTMuMDM3LTEuODUyLTMuMDM3LTEuODUzIDAtMi4xMzYgMS40NDUtMi4xMzYgMi45Mzl2NS42NjdIOS4zNTFWOWgzLjQxNHYxLjU2MWguMDQ2Yy40NzctLjkgMS42MzctMS44NSAzLjM3LTEuODUgMy42MDEgMCA0LjI2NyAyLjM3IDQuMjY3IDUuNDU1djYuMjg2ek01LjMzNyA3LjQzM2EyLjA2MiAyLjA2MiAwIDAgMS0yLjA2My0yLjA2NSAyLjA2NCAyLjA2NCAwIDEgMSAyLjA2MyAyLjA2NXptMS43ODIgMTMuMDE5SDMuNTU1VjloMy41NjR2MTEuNDUyek0yMi4yMjUgMEgxLjc3MUMuNzkyIDAgMCAuNzc0IDAgMS43Mjl2MjAuNTQyQzAgMjMuMjI3Ljc5MiAyNCAxLjc3MSAyNGgyMC40NTFDMjMuMiAyNCAyNCAyMy4yMjcgMjQgMjIuMjcxVjEuNzI5QzI0IC43NzQgMjMuMiAwIDIyLjIyMiAwaC4wMDN6Ii8%2BPC9zdmc%2B&style=flat-square" alt="Warmbly on LinkedIn" /></a>
    <a href="https://docs.warmbly.com"><img src="https://img.shields.io/badge/Docs-1f6feb?style=flat-square" alt="Docs" /></a>
    <a href="https://github.com/sponsors/warmbly"><img src="https://img.shields.io/badge/Sponsor-EA4AAA?logo=githubsponsors&logoColor=white&style=flat-square" alt="Sponsor Warmbly on GitHub" /></a>
    <a href="https://github.com/warmbly/warmbly/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/warmbly/warmbly/ci.yml?branch=main&style=flat-square&label=CI" alt="CI status" /></a>
    <a href="https://github.com/warmbly/warmbly/releases"><img src="https://img.shields.io/github/v/release/warmbly/warmbly?style=flat-square" alt="Latest release" /></a>
    <a href="./LICENSE"><img src="https://img.shields.io/github/license/warmbly/warmbly?style=flat-square" alt="License" /></a>
  </p>

  <p>
    <a href="#warmblys-biggest-opportunity">Product vision</a> ·
    <a href="#features">Features</a> ·
    <a href="#how-it-works">How it works</a> ·
    <a href="#quick-start">Quick start</a> ·
    <a href="#self-hosting">Self-hosting</a> ·
    <a href="#documentation">Docs</a> ·
    <a href="#community">Community</a> ·
    <a href="#support-and-enterprise">Support</a>
  </p>

  <p><i>⭐ Help us reach more senders and grow the Warmbly community. Star this repo!</i></p>
</div>

# Warmbly's biggest opportunity

After auditing the codebase, my conclusion is that Warmbly is solving a much bigger problem than email warmup.

The underlying problem is that businesses struggle to consistently turn potential customers into meaningful business relationships without wasting time, money, and the goodwill of the people they contact.

Warmbly already has much of the infrastructure needed to solve that problem.

[Read the full audit with 66 source-code references](./PRODUCT_AUDIT.md)

[Building our own warmup pool and placement panel](./WARMUP_POOL.md) covers the local sandbox, a pilot with company-owned inboxes, and the safeguards we need before inviting clients.

## 1. What Warmbly actually does

I rebuilt the code-review-graph index and analyzed the architecture, execution paths, database queries, product documentation and frontend.

| Audit coverage | Count |
|---|---:|
| Files indexed | 8,517 |
| Code graph nodes | 78,570 |
| Relationships | 630,293 |
| Detected execution flows | 7,031 |
| Architectural communities | 23 |

Warmbly effectively contains several products working together.

| Capability | Problem it solves |
|---|---|
| Lead discovery and enrichment | Who could become a customer? |
| Mailbox infrastructure | How can we reliably operate outreach? |
| Warmup and deliverability | How can we monitor and protect sending health? |
| Campaign orchestration | How and when should we contact someone? |
| Multichannel outreach | Where should we reach them? |
| Unified inbox | How do we manage every conversation? |
| AI and automations | How do we reduce repetitive work? |
| CRM and meetings | How do we progress opportunities? |
| Agency management | How do we operate this for multiple clients? |
| Self-hosting | How do we retain control of our infrastructure and data? |

That last combination is particularly interesting. Warmbly already spans much of the customer acquisition process.

## 2. Applying the five whys

| Why | Answer |
|---|---|
| Why does Warmbly exist? | Businesses need to send outreach and manage multiple mailboxes reliably. |
| Why do they need to send outreach? | They need to reach potential customers consistently. |
| Why do they need to reach potential customers? | They need to generate interest and start conversations. |
| Why do they need those conversations? | They need to identify genuine opportunities and convert them into customers. |
| Why is that difficult? | Finding the right people, earning their attention, recognizing their intent and following through consistently requires considerable effort and coordination. |

### What happens if we keep asking why?

- Give a business perfect email deliverability. It still needs to find relevant prospects.
- Give it perfect prospect data. It still needs to earn their interest.
- Give it interested prospects. It still needs to respond appropriately.
- Give it automated responses. It still needs to establish fit, earn trust and advance the relationship.

The underlying problem remains.

> Businesses lack a reliable, repeatable way to turn potential customer interest into qualified opportunities while respecting people's attention and preferences.

That is the root problem I would build around.

## 3. Where the current product falls short

I found several concrete examples in the implementation.

### A. Warmbly can optimize for the wrong result

The campaign optimization engine selects winning variants using open rate, click rate or reply rate. Reply rate is the default.

Consider this hypothetical experiment.

| Metric | Campaign A | Campaign B |
|---|---:|---:|
| Delivered emails | 1,000 | 1,000 |
| Replies | 80 | 40 |
| Qualified opportunities | 4 | 16 |
| Reply rate | 8% | 4% |
| Opportunity rate | 0.4% | 1.6% |

Campaign A leads on the default optimization metric. Campaign B generates four times as many qualified opportunities.

Warmbly already differentiates positive, negative and unsubscribe replies in analytics. Its experiment engine could make much better use of those signals.

[Optimization logic](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/app/advanced/step_ab.go#L64) · [Analytics implementation](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/repository/pg_analytics.go#L293)

### B. Stopping outreach and measuring engagement are intertwined

With company-wide stopping enabled, one fresh human email from a company can cause several eligible colleagues to be counted as having replied.

Stopping those follow-ups makes sense. Counting them as separate engagement signals can distort campaign performance.

I would separate observed customer behavior from the operational decisions it triggers.

[Company reply handling](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/app/advanced/service.go#L1124) · [Reply recording](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/repository/pg_campaign_progress.go#L1190)

### C. The customer acquisition feedback loop is incomplete

Warmbly already supports meetings, deals, revenue attribution, CRM synchronization and automated tasks.

However, the booking paths I inspected primarily establish contact relationships. They don't reliably establish which campaign earned the meeting or whether the meeting actually occurred.

That limits what the product can learn about successful acquisition.

[Booking implementation](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/app/integration/calendly.go#L166) · [Deal attribution](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/models/crm.go#L165)

### D. Client reporting has a measurable accuracy issue

I also found that the positive reply headline can undercount results when a report covers more than 200 sending campaigns. Its numerator is calculated from a limited campaign table while its denominator covers the full reporting scope.

[Report calculation](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/app/analytics/client_report.go#L14) · [Campaign limit](https://github.com/PlaybookMediaLLC/warmbly/blob/a0051075f400b346080fd0802ab9eaa77dcad349/internal/models/client_report.go#L84)

## 4. How I would rework Warmbly

I would evolve it into an AI-assisted customer acquisition platform organized around customer relationships and business outcomes.

The fundamental change would be what the user asks the product to accomplish.

**Today**

> Send this campaign to these 5,000 contacts.

**Future**

> Help me generate 20 qualified sales conversations this month with US accounting firms that employ 10–50 people. Here is my offer, qualification criteria, budget and available meeting capacity.

Warmbly would help plan, execute, measure and improve that objective within the customer's approved boundaries.

### The proposed product

| Capability | What it would do |
|---|---|
| Acquisition planning | Translate a business objective into audience requirements, outreach capacity and a measurable plan. |
| Customer intelligence | Identify relevant companies, evaluate fit and explain why each prospect deserves consideration. |
| Relationship coordination | Consolidate interactions across campaigns, email, social, forms, meetings and CRM records. |
| Next-action recommendations | Recommend who to contact, who to answer, who to wait for and who to leave alone. |
| Opportunity management | Ensure every qualified conversation has an owner, an agreed next step and a deadline. |
| Outcome measurement | Connect acquisition activity to accepted opportunities, attended meetings and won deals. |
| Continuous improvement | Learn which audiences, offers and approaches produce meaningful outcomes. |

All of this should preserve suppression, consent, human approvals, provider restrictions and self-hosting.

## 5. The feature I would build first

### A unified opportunity inbox

Warmbly already has most of the building blocks.

Imagine opening the application every morning and seeing this illustrative view.

| Company | Customer signal | Recommended action | Owner |
|---|---|---|---|
| Acme | Requested pricing | Review and answer pricing request | Maya |
| Northstar | Requested a demo | Confirm availability | James |
| Meridian | Asked to reconnect next quarter | Review on the agreed date | David |
| Summit | Meeting canceled | Review relationship before contacting | Maya |
| Atlas | Declined the offer | Close the opportunity | Automatic |

Each opportunity would have a history, qualification status, evidence, owner and next action.

For agencies, clients could accept or decline submitted opportunities and explain why. That feedback could improve future targeting and campaign decisions.

This is the first opportunity I would validate because it connects capabilities Warmbly already possesses.

## 6. The bigger business opportunity

I see three possible directions.

| Direction | Opportunity | My assessment |
|---|---|---|
| Email infrastructure | Improve mailbox operations, deliverability diagnostics and sending reliability | Strong foundation |
| AI outbound platform | Help businesses discover prospects and execute effective outreach | Natural expansion |
| Customer acquisition and relationship management | Help businesses generate, qualify, progress and measure opportunities across channels | Highest strategic potential |

I would pursue the third direction while retaining the first two as foundational capabilities.

The most valuable information Warmbly could accumulate within each customer's workspace is the relationship between who was contacted, why they were contacted, what they wanted, what happened next and whether the relationship produced business value.

That information could make the product increasingly useful over time.

## 7. Recommended execution roadmap

| Phase | Priority |
|---|---|
| 1. Measurement | Correct engagement accounting, booking identity and reporting accuracy. |
| 2. Opportunity management | Build the unified opportunity inbox, qualification workflow and ownership tracking. |
| 3. Business outcomes | Connect campaigns to accepted opportunities, attended meetings and won deals. |
| 4. Intelligence | Recommend audiences, messaging and next actions using verified outcomes. |
| 5. Goal-driven acquisition | Let customers define acquisition objectives and have Warmbly propose and execute approved plans. |

I would reuse the existing scheduler, workers, event processing, CRM, inbox, automation engine and agent infrastructure. A ground-up rewrite would discard substantial working functionality.

## 8. Change the primary success metric

I would make Warmbly's primary product metric:

**Qualified opportunities accepted per 100 eligible companies.**

Supporting metrics would include:

- Meetings actually attended
- Time to first meaningful response
- Qualified opportunities left unanswered
- Customer acquisition cost
- Revenue associated with outreach
- Complaints, unsubscribes and duplicate outreach

The objective is to help customers generate more business value with fewer unnecessary interactions.

---

## My final recommendation

If I were responsible for Warmbly's product strategy, I would position it around this promise.

> Warmbly helps businesses find the right customers, start meaningful conversations and turn genuine interest into measurable business opportunities.

The most compelling part of this opportunity is how much of the underlying infrastructure already exists in the repository.

**Audit limitations:** I performed a static code and architecture audit at commit [a0051075f400](https://github.com/PlaybookMediaLLC/warmbly/tree/a0051075f400b346080fd0802ab9eaa77dcad349). I did not run the application, inspect production data or validate customer demand. The strategic opportunity remains a hypothesis to test with customers. The goal tracker was unavailable, but the audit was completed and no repository files were changed.

---

## Warmbly

Warmbly runs cold email campaigns from the mailboxes you already own and warms
them so they keep landing in the inbox. Opens, clicks, and replies land in a
shared dashboard the moment they happen, and it's AI-native, so your team and its
agents work in it together, live.

https://github.com/user-attachments/assets/378a510a-bb99-425f-925e-04300184938b

## Features

- **Campaigns** - multi-step sequences with per-mailbox caps and spacing
- **Unified inbox** - every mailbox and reply in one place
- **CRM** - contacts, pipelines, deals, tasks, meetings
- **Warmup** - a pool of monitored mailboxes, not throwaway accounts
- **Deliverability** - bounces, complaints, suppression, inbox placement
- **Automations** - visual reply playbooks with AI steps
- **Integrations** - HubSpot, Slack, Zapier, REST API, webhooks
- **Realtime** - live presence and edits across your team

<p align="center">
  <img src="docs/assets/dashboard-campaigns.png" alt="Campaigns" width="49%" />
  <img src="docs/assets/dashboard-inbox.png" alt="Unified inbox" width="49%" />
</p>

## How it works

Warmbly splits into a **control plane** (backend API, consumer, Postgres, Redis,
and the event bus) that owns all state, and an **execution plane** of
interchangeable Go workers that send and sync mail. Workers never touch Postgres,
and outbound mail leaves through each mailbox's own provider, not the worker's IP,
so you add throughput by running more workers.

```mermaid
flowchart LR
  MB["Your mailboxes"] --> API
  subgraph CP["Control plane"]
    direction TB
    API["Backend API"] --> DB[("Postgres")]
    API --> BUS{{"Event bus"}}
  end
  BUS --> W1["Worker"]
  BUS --> W2["Worker"]
  BUS --> W3["Worker"]
  W1 --> P["Gmail · Microsoft · SMTP"]
  W2 --> P
  W3 --> P
  P --> R["Recipients"]
```

Secrets use envelope encryption, with a local AES master key by default or AWS KMS
if you prefer. Full write-up in the
[architecture docs](https://docs.warmbly.com/development/architecture/).

## Quick start

You need Docker, Go 1.25, and pnpm.

```bash
git clone https://github.com/warmbly/warmbly && cd warmbly
make dev
```

Open `http://localhost:5173` and log in with `dev@warmbly.com` / `password123`;
the login code lands in Mailpit at `http://localhost:18025`. Every make target,
the native services, and how seeding works are in the
[local development guide](https://docs.warmbly.com/development/local-development/).

> [!WARNING]
> `make dev` and `make up` share one database, and seeded fixture accounts claim
> the instance. Planning to self-host from the same machine? Read
> [first run](https://docs.warmbly.com/development/first-run/) first.

## Self-hosting

<a href="https://docs.warmbly.com/development/deployment-guide/"><img src="https://img.shields.io/badge/Runs%20on-Docker%20Compose-2496ED?logo=docker&logoColor=white&style=flat-square" alt="Runs on Docker Compose" /></a>

Warmbly runs with **no cloud account of any kind**: no AWS, no GCP, no Stripe, no
Kafka. One command brings up the whole platform on local, open-source pieces:

```bash
curl -fsSL https://warmbly.com/install.sh | sh
```

That pulls the published release images, writes a real `.env`, starts the stack
and prints the one-time link that claims the instance and makes you its admin.
No clone, no compiler, under two minutes. Add `--wizard` and it asks where each
store lives, what is kept and for how long, and how it is backed up. The script
is checksummed at `install.sh.sha256` if you would rather download, verify and
read it first, `--dry-run` prints every file it would write without touching
anything, and `--demo` walks the whole wizard while installing nothing. Full
flag list: [install](https://docs.warmbly.com/development/install/).

To build it from source instead:

```bash
git clone https://github.com/warmbly/warmbly && cd warmbly
make up
```

Either way you need Docker with Compose v2; the build path also wants about
10 GB of free disk. If anything looks wrong, `make doctor` prints the instance
state and every failing check.

On Coolify, deploy
[`deploy/docker-compose.coolify.yml`](deploy/docker-compose.coolify.yml) instead
of the root `docker-compose.yml`, which Coolify rejects: set **Docker Compose
Location** to `/deploy/docker-compose.coolify.yml`, or paste the file into an
empty Compose resource. Full steps:
[Deploy on Coolify](https://docs.warmbly.com/development/coolify/).

From here the
[self-hosting guide](https://docs.warmbly.com/development/deployment-guide/)
covers the rest: your own secrets, production hardening, mail and single
sign-on, HTTPS, connecting Gmail and Microsoft mailboxes, scaling workers, and
backups. Account recovery and every operator command live in
[`warmblyctl`](https://docs.warmbly.com/development/warmblyctl/), the CLI baked
into the backend image; it talks to the database directly, so it works when
signing in does not.

## Documentation

The full docs live at **[docs.warmbly.com](https://docs.warmbly.com)**.

| Read this | To learn |
|-----------|----------|
| [Install](https://docs.warmbly.com/development/install/) | The one-command install and its wizard: where the data lives, what is kept, how it is backed up |
| [Self-hosting guide](https://docs.warmbly.com/development/deployment-guide/) | Building from source, then production, backups, and scaling the worker fleet |
| [Data control](https://docs.warmbly.com/development/data-control/) | Every store's location, every retention window, instance backups, and moving to another host |
| [First run](https://docs.warmbly.com/development/first-run/) | Claiming the instance, reissuing the setup link, and what to do when accounts already exist |
| [Accounts and access](https://docs.warmbly.com/development/accounts-and-access/) | Registration modes, inviting people with or without a mail relay, SSO, and recovering access |
| [`warmblyctl`](https://docs.warmbly.com/development/warmblyctl/) | The operator CLI: creating accounts, setting passwords, granting admin, and instance status |
| [Configuration reference](https://docs.warmbly.com/development/configuration/) | Every environment variable, its default, and whether changing it needs a restart |
| [Instance health](https://docs.warmbly.com/development/instance-health/) | The checks the admin panel runs against your deployment, and `make doctor` |
| [Troubleshooting](https://docs.warmbly.com/development/troubleshooting/) | The errors self-hosters actually hit, and the command that fixes each one |
| [Local development](https://docs.warmbly.com/development/local-development/) | Every make target, the native services, and how seeding works |
| [Architecture](https://docs.warmbly.com/development/architecture/) | How the control plane and workers split the job, plus the encryption model |
| [API reference](https://docs.warmbly.com/api/) | Endpoints, auth, permissions, and webhooks |

## Community

Have a question, found a bug, or want to shape where Warmbly goes next?

- **[Discord](https://dc.warmbly.com)** - chat with the team and other senders
- **[GitHub Issues](https://github.com/warmbly/warmbly/issues)** - report bugs and request features
- **[X / @WarmblyHQ](https://x.com/WarmblyHQ)** - follow along for updates and releases
- **[LinkedIn](https://www.linkedin.com/company/warmbly/)** - company news and product updates
- **[GitHub Sponsors](https://github.com/sponsors/warmbly)** - support Warmbly's development
- **Email** - reach us at `team@warmbly.com`

## Support and enterprise

> [!NOTE]
> <i>**Need a hand? We are happy to help.** Ask in [Discord](https://dc.warmbly.com), open a [GitHub issue](https://github.com/warmbly/warmbly/issues), or email `team@warmbly.com`, and someone on the team will get back to you.</i>
>
> <i>**Running Warmbly at scale, or would you rather we run it for you?** We offer **enterprise support** and **managed infrastructure**: we can host and operate the whole platform for your organization, help you deploy and scale the worker fleet, tune deliverability, migrate your sending onto Warmbly, and stand behind it with a support agreement built around your team. Tell us what you need at `team@warmbly.com` or reach out on X.</i>

<p>
  <a href="https://x.com/WarmblyHQ"><img src="https://img.shields.io/badge/Follow%20@WarmblyHQ%20on%20X-000000?logo=x&logoColor=white&style=flat-square" alt="Follow @WarmblyHQ on X" /></a>
  <a href="https://www.linkedin.com/company/warmbly/"><img src="https://img.shields.io/badge/Follow%20on%20LinkedIn-0A66C2?logo=data:image/svg%2Bxml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI%2BPHBhdGggZmlsbD0id2hpdGUiIGQ9Ik0yMC40NDcgMjAuNDUyaC0zLjU1NHYtNS41NjljMC0xLjMyOC0uMDI3LTMuMDM3LTEuODUyLTMuMDM3LTEuODUzIDAtMi4xMzYgMS40NDUtMi4xMzYgMi45Mzl2NS42NjdIOS4zNTFWOWgzLjQxNHYxLjU2MWguMDQ2Yy40NzctLjkgMS42MzctMS44NSAzLjM3LTEuODUgMy42MDEgMCA0LjI2NyAyLjM3IDQuMjY3IDUuNDU1djYuMjg2ek01LjMzNyA3LjQzM2EyLjA2MiAyLjA2MiAwIDAgMS0yLjA2My0yLjA2NSAyLjA2NCAyLjA2NCAwIDEgMSAyLjA2MyAyLjA2NXptMS43ODIgMTMuMDE5SDMuNTU1VjloMy41NjR2MTEuNDUyek0yMi4yMjUgMEgxLjc3MUMuNzkyIDAgMCAuNzc0IDAgMS43Mjl2MjAuNTQyQzAgMjMuMjI3Ljc5MiAyNCAxLjc3MSAyNGgyMC40NTFDMjMuMiAyNCAyNCAyMy4yMjcgMjQgMjIuMjcxVjEuNzI5QzI0IC43NzQgMjMuMiAwIDIyLjIyMiAwaC4wMDN6Ii8%2BPC9zdmc%2B&style=flat-square" alt="Follow Warmbly on LinkedIn" /></a>
  <a href="https://dc.warmbly.com"><img src="https://img.shields.io/badge/Join%20the%20Discord-5865F2?logo=discord&logoColor=white&style=flat-square" alt="Join the Discord" /></a>
  <a href="mailto:team@warmbly.com"><img src="https://img.shields.io/badge/Email%20the%20team-1f6feb?style=flat-square" alt="Email the team" /></a>
</p>

## Star the repository ⭐

<img width="1280" height="720" alt="warmbly-star" src="https://github.com/user-attachments/assets/c9bd34f7-c384-4f10-91e4-215fcea09986" />

## Contributing

Pull requests are welcome. Keep each one to a single logical change, and open an
issue first for larger design or product changes. Before you open a PR, run the
checks for the tree you touched (`make fmt` and `make lint` for Go, `pnpm
typecheck` and `pnpm lint` for the frontends). See [CONTRIBUTING.md](CONTRIBUTING.md).

## Security

Found a vulnerability? Email `team@warmbly.com` instead of opening a public issue.
We prefer responsible disclosure and credit reporters in the release notes.

## License

Apache License 2.0. Copyright 2026 Mindroot Ltd. See [LICENSE](./LICENSE).
