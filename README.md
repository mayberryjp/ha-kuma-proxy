# HA+UK SIDECAR

A joint Vue 3 / Vuetify / TypeScript frontend and Bottle / Waitress backend.
SQLite stores HA sensor inventory, observed enum states, healthy conditions, and
managed Kuma monitor IDs. The app discovers HA entities and manages registry cleanup; Kuma
polls each monitored entity's exact `/api/states/<entity_id>` endpoint.

## Install with Docker Compose

The published image is **`docker.io/mayberry4477/ha-kuma-proxy:latest`**.
One container runs the frontend, API, and background worker. SQLite data lives in
the persistent `sensor-data` volume. No local Python, Node.js, or source build is
required. Home Assistant, Uptime Kuma, and its API sidecar run separately.

### Prerequisites

- Docker Engine or Docker Desktop with Docker Compose v2 (`docker compose`).
- A running Home Assistant instance and a long-lived access token.
- A running Uptime Kuma instance and the
  [uptime-kuma-v2-api sidecar](https://github.com/mayberryjp/uptime-kuma-v2-api),
  with an API key and JSON-query monitor support. See [Sidecar compatibility](#sidecar-compatibility).
- The app must reach HA and the sidecar. **Kuma itself must also resolve and reach
  the HA address**, because Kuma performs the sensor checks directly.

### 1. Get the Compose file

Save [docker-compose.yml](docker-compose.yml) in a dedicated installation folder.
For example, in PowerShell:

```powershell
New-Item -ItemType Directory -Path ha-kuma-proxy; Set-Location ha-kuma-proxy; Invoke-WebRequest -Uri https://raw.githubusercontent.com/mayberryjp/ha-kuma-proxy/main/docker-compose.yml -OutFile docker-compose.yml
```

The file already references the published image; you do not need to clone the
source repository or build an image.

### 2. Configure your connections

Create a file named `.env` beside `docker-compose.yml`, replacing the example
values with your actual addresses and credentials:

```dotenv
HA_BEARER_TOKEN=replace-with-your-ha-long-lived-token
HA_BASE_URL=https://ha.example.net
UK_V2_BASE_URL=http://kuma-api.example.net:8000
UK_V2_API_KEY=replace-with-your-sidecar-api-key
```

Compose reads this file automatically. You can instead supply these variables
through your deployment environment or secret manager. Never commit or share
the `.env` file. Existing shell environment variables take precedence over it.

Create the HA token in your HA profile under **Long-lived access tokens**.
Use an administrator token if you intend to delete HA registry entities.
Use origin URLs: do not append `/api` to the HA URL or `/v1` to the sidecar URL.
`localhost` inside a container refers to that container, not your HA or Kuma host.
See [Configuration](#configuration) for permissions and network security.

### 3. Start the app

From the installation folder:

```powershell
docker compose up -d --pull always app
```

This pulls the image and starts the app. Open **http://127.0.0.1:8000** on the
Docker host. The supplied Compose file binds only to loopback; remote access
requires an authenticated reverse proxy or an intentional private-network binding.
Do not expose this administration app directly to the internet.

Click **Sync sensors**, select a device or integration, and configure a sensor's
healthy condition. For example, battery `>= 20` means healthy at 20 and above.
The editor closes once the condition is saved locally. **Pending** means the
background worker has not yet delivered it to Kuma (up to the configured
`RECONCILE_INTERVAL_SECONDS`, 60 seconds by default, plus processing time).
The page refreshes only the current sensor page and group summaries every 60
seconds without blocking the next edit; it does not download the full inventory.
Monitor removals are also queued for the worker. **Synced** means the monitor
configuration was delivered, not that its live check is UP.
Notifications must be configured in Uptime Kuma.

Check startup status and logs with:

```powershell
docker compose ps; docker compose logs --tail 100 app
```

`/health` checks app liveness; `/ready` also checks the database, HA, and sidecar.
If pulling reports access denied or a missing image, the publisher must first
complete an image release; see [Publishing the image](#publishing-the-image).

### Update or restart

Run updates from the **same installation folder**, keeping the same Compose
project name and volume:

```powershell
docker compose up -d --pull always app
```

This pulls `latest` and recreates the app when the image changes, preserving
SQLite inventory and rules. Back up your data before updating.
After changing credentials in `.env`, apply them with:

```powershell
docker compose up -d --force-recreate app
```

For a restart without changing the image or environment:

```powershell
docker compose restart app
```

**Do not run `docker compose down -v`** unless you intend to delete the database.
See [Container operation and backups](#container-operation-and-backups).

## Features

- A compact single-page interface with rounded blue action buttons, Kuma-style
  green statuses, and dark surfaces. A teal-and-blue segmented circular mark is shared
  by the navbar and favicon, beside the compact HA+UK SIDECAR title in matching teal and blue.
  The header brand links to the inventory root;
  Requests & Roadmap opens the project's GitHub issues. The last successful inventory
  sync is shown in local time as `yyyy-mm-dd hh:mm:ss`, inline with the controls on
  wide screens. On mobile, a hamburger setup menu contains Requests & Roadmap
  and Sync sensors as plain menu items, plus the last sync time; the overview KPI row is hidden to leave
  more room for the inventory.
  Devices (or integrations/domains) start expanded on mobile; Configured sensors
  starts collapsed. Tap their headings to expand or collapse them.
  A selected group's entities remain visible.
  Expanded mobile group navigation can use up to 60% of the available screen height,
  leaving roughly 40% for the lower sensor section.
  Sensor rows become labeled cards on mobile, with wrapping values and accessible
  condition, details, and delete actions instead of horizontal table scrolling.
  State values use a blue accent on both layouts; unknown, unavailable, and missing
  states retain their warning color.
  The theme toggle is hidden;
  previously saved theme preferences are still honored.
- Discover all currently exposed `sensor` and `binary_sensor` entities.
- An on-demand configuration popup: add, edit, reset, and confirm monitor removal.
  Outlined, filled fields with dropdown arrows and visible focus rings distinguish
  editable values in both light and dark themes.
  These create Kuma monitors, not new HA entities.
  Missing sensors with saved rules can still open the editor to remove only
  their Kuma monitor. Condition fields and saving stay disabled until the sensor
  returns; permanent HA entity deletion remains a separate confirmation.
  Unsaved drafts survive grouping, filtering, paging, and inventory refresh within
  the current visit; save to persist them to SQLite (reload discards unsaved drafts).
- A searchable left navigator for devices, integrations, and domains, with one
  selected group's entity table on the right. The landing page lists configured
  sensors across all groups, including pending additions, sync failures, and
  in-progress removals, with device names, search, filters, and pagination.
  Removing sensors stay visible until reconciliation or the local recovery override
  clears their rule. The Configured count excludes in-progress removals.
  Group selections use shareable
  `/groups/<device|integration|domain>/<group key>` URLs, so refresh and browser
  back/forward restore the selected group. Grouping, searches, filters, counts,
  and pagination run server-side against SQLite. The browser receives compact
  group summaries and at most 50 sensor records, not the entire inventory;
  group navigation scrolls independently.
  Navigation labels use 16px system-ui text with a 24px line height. Sensor icons
  use HA's custom Material Design icon when supplied, otherwise the device class
  (battery, temperature, door, motion, and others) in entity rows. The left navigator
  has no type icons or reserved icon column; labels and subtitles align to its left padding.
- Integration and device context appears above the selected table; sensor identity, condition,
  state, configuration status, and last seen remain in each row. Expand details for
  device class, manufacturer/model, original name, category, timestamps, known enum states, and
  the exact configured HA request and Kuma JSONata query. Metadata is refreshed on
  discovery; missing registry fields are labeled, not inferred.
  Displayed timestamps, including timestamp sensor states, use local time in
  `yyyy-mm-dd hh:mm:ss` format. Last seen appears directly after Sensor.
  Table values do not wrap or spill into adjacent columns; long values, conditions,
  and sync errors are ellipsized with their full text on hover. Narrow screens
  scroll the table horizontally to keep timestamp and status columns readable.
- Group by device, integration, or entity domain; search and filter configured sensors.
- Numeric healthy conditions: `>`, `>=`, `<`, `<=`, `==`, `!=`.
  New numeric conditions default to Above (`>`); saved rules and drafts retain their comparison.
- Enum healthy conditions: exact, case-sensitive `==` / `!=`, including custom states.
- State choices include HA-declared/observed states and inferred binary `off` / `on`.
  Binary device classes provide labels such as `off (Closed)` / `on (Open)`;
  rules and queries still use the raw HA state.
- Independent Availability check and Value check toggles; enable either or both.
  Availability-only monitoring needs no threshold and is healthy for any string
  state except `unknown` / `unavailable`. Value checks require an available state
  that passes the condition, even when the availability toggle is off.
  Existing rules keep both checks enabled.
- One independently configurable monitor per sensor, with editable check interval.
- Create, update, and remove managed JSON-query monitors through your v2 sidecar.
- Managed Kuma names use `HOMEASSISTANT SENSOR <SENSOR NAME>` in all uppercase
  (150 characters max, truncated after uppercasing).
  Existing managed monitors receive the same naming format on their next reconciliation;
  HA entity names and the sensor inventory's display names remain unchanged.
- Background discovery (300s default), reconciliation (60s), and UI refresh (60s).
- Sync removes unconfigured entities absent from both HA states and its entity registry.
  Configured entities retain their inventory, condition, and monitor; Kuma reports DOWN on HA 404.
  Missing entities still in the registry are retained, as are all missing entities when
  registry discovery fails.
- `unknown`, `unavailable`, missing state, and nonnumeric numeric states always fail.
- Pending/error configuration is visible; a stored condition is not falsely labeled applied.

The configured condition describes **healthy**, not alerting, values. Example:
battery `>= 20` means UP at 20 and above. Temperature `< 30` means DOWN at 30.
The generated JSONata expression returns a Boolean; Kuma compares it `== true`.
The UI's "Synced" label describes configuration delivery, **not live monitor health**.

## Sidecar compatibility

The [uptime-kuma-v2-api fork](https://github.com/mayberryjp/uptime-kuma-v2-api)
must support creating, reading, and updating `json-query` monitors, including
their query expressions and Authorization headers. If your deployed version lacks
this support, apply the included
[compatibility patch](patches/uptime-kuma-v2-api-json-query.patch) in that repository,
then rebuild/redeploy the sidecar. It adds the type, default payload, validated
query fields, and query/header patch support. It does not expose bearer credentials
in monitor read responses.

```powershell
git clone https://github.com/mayberryjp/uptime-kuma-v2-api.git; Set-Location uptime-kuma-v2-api; Invoke-WebRequest -Uri https://raw.githubusercontent.com/mayberryjp/ha-kuma-proxy/main/patches/uptime-kuma-v2-api-json-query.patch -OutFile ha-kuma-json-query.patch; git apply --check .\ha-kuma-json-query.patch; git apply .\ha-kuma-json-query.patch
```

Run these commands from a parent folder, not inside the app's installation folder.
Only apply the patch if its check succeeds and the changes are not already present;
otherwise use a compatible sidecar version. Follow the sidecar's own build/deployment
instructions. Do not configure real monitors until compatibility is confirmed.

## Configuration

All deployment variables are listed in [docker-compose.yml](docker-compose.yml).
Supply credentials in your deployment environment or secret manager; do not put
them in source control. Compose reads the `.env` file beside its configuration; for local development,
the backend also reads `.env` or accepts normal process environment variables.
The repository excludes `.env` from Git:

| Variable | Meaning / default |
| --- | --- |
| `HA_BEARER_TOKEN` | Required HA long-lived access token |
| `HA_BASE_URL` | Required HA origin, e.g. `http://homeassistant:8123` (no `/api`) |
| `UK_V2_BASE_URL` | Required sidecar origin, e.g. `http://kuma-api:8000` (no `/v1`) |
| `UK_V2_API_KEY` | Required sidecar key sent as `X-API-Key` |
| `DATABASE_URL` | `sqlite:///data/ha-kuma.db`; persistent local file required |
| `SYNC_INTERVAL_SECONDS` | `300`, minimum `30` |
| `RECONCILE_INTERVAL_SECONDS` | `60`, minimum `10` |
| `REQUEST_TIMEOUT_SECONDS` | `20` |
| `API_LISTEN_ADDRESS` | `127.0.0.1` locally, `0.0.0.0` inside container |
| `API_PORT` | `8000` |
| `STATIC_DIR` | `frontend/dist`, `/app/frontend/dist` in container |
| `LOG_LEVEL` | `INFO` |
| `TZ` | Container local timezone, `America/New_York` by default |

Create the HA token under your HA profile's **Long-lived access tokens** section.
Device/integration grouping uses HA's WebSocket entity and device registries.
If registry permissions or connectivity fail, discovery still works and a visible
warning explains the grouping fallback. Disabled entities not exposed in HA state
are not polled. Enum options include HA-declared and historically observed states.

**HA_BASE_URL must be reachable both from this app and from the Kuma server**:
Kuma, not this frontend/backend, performs each sensor probe. Prefer HTTPS whenever
credentials cross an untrusted network. Redirects are disabled on monitor probes.
HA credentials remain server-side and are necessarily stored by Kuma in each
monitor's Authorization header; only trusted Kuma administrators should have access.
Rotate the token in the app environment and restart; reconciliation updates headers.

This is a private-network administration tool with no built-in user accounts.
Do not expose it publicly. Use an authenticated reverse proxy for shared deployments.
Cross-origin mutations are rejected; JSON bodies are required to limit browser CSRF.
The same-origin frontend does not require CORS.

## Local development (PowerShell)

Use Python 3.12+ and Node.js 22.12+ (or current Node.js 24/26).
Clone the source repository if you installed using only the Compose file:

```powershell
git clone https://github.com/mayberryjp/ha-kuma-proxy.git; Set-Location ha-kuma-proxy
```

Create `.env` in the repository root as shown in the install instructions, or set
the four required variables in each backend terminal first.

```powershell
python -m venv .venv; .\.venv\Scripts\python.exe -m pip install -e ".[dev]"; .\.venv\Scripts\alembic.exe upgrade head
```

API terminal:

```powershell
.\.venv\Scripts\python.exe -m ha_kuma_proxy
```

Worker terminal (needed for periodic sync; UI sync buttons also work without it):

```powershell
.\.venv\Scripts\python.exe -m ha_kuma_proxy.workers.sync
```

Frontend terminal:

```powershell
Set-Location frontend; npm ci; npm run dev
```

Open `http://127.0.0.1:3030`. Production serves the frontend and API together on
port 8000 from the combined image.

## Building from source (optional)

Normal installation uses the published image and does not require this step.
From a source checkout, build a local image with the tag referenced by Compose:

```powershell
docker build -t docker.io/mayberry4477/ha-kuma-proxy:latest .; docker compose up -d --pull never app
```

For restricted build networks, pass `--build-arg PIP_INDEX_URL=<approved-mirror-url>`
to `docker build`. Keep credentials out of build arguments.

The build uses separate frontend and Python dependency stages. Only compiled
frontend assets, installed Python packages, migrations, and runtime configuration
are copied into the final Python slim image. Supervisor uses the same Python
runtime as the app, avoiding a second Debian Python installation; dependency
bytecode and build artifacts are excluded.

## Publishing the image

The [publish workflow](.github/workflows/docker-publish.yml) runs quality checks
and publishes `docker.io/mayberry4477/ha-kuma-proxy:latest` and a commit-SHA tag
after successful pushes to `main`.
Repository administrators must configure GitHub Actions secrets
`DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`; the account/token must be able to push
to `mayberry4477/ha-kuma-proxy` on Docker Hub. Make the Docker Hub repository public
for unauthenticated installation. A failed Docker Hub login does not publish an
image; correct the secrets and rerun the workflow before asking users to pull it.

## Container operation and backups

Compose defines only this app; HA and the Kuma sidecar are externally managed.
The named volume preserves SQLite inventory and rules. Back up the SQLite database
using SQLite's backup API or stop the app and copy the entire data volume (including
WAL files). Do not delete the volume when updating the image.

The container runs database migrations to completion before starting Supervisor,
which manages the API and worker. A migration failure stops startup and logs the
original error instead of leaving the API and worker in a migration-wait restart
loop. API/worker also verify the migration head before serving.
Bind-mounted data directories and existing SQLite files must be writable by the
image's `appuser` UID/GID; startup does not change host ownership or permissions.
`/health` checks process liveness; `/ready` checks migrated DB, HA, and sidecar readiness.
No container HEALTHCHECK is embedded.

## Failure handling and ownership

Desired conditions commit before external operations. An unavailable sidecar leaves
them pending; retry sync or wait for the worker. Only monitors with the app's unique
description marker are adopted/edited/deleted. Do not edit that marker in Kuma.
Creation is verified by reading the acknowledged monitor back and checking its ID,
marker, and JSON-query type before reporting Synced. A failed verification retains
the uncertain-create flag rather than trusting an unrelated ID or creating duplicates.
During reconciliation, a unique matching marker takes priority over a saved ID;
an incorrect saved association is repaired without modifying the unrelated monitor.
An acknowledged missing monitor is not silently recreated; remove/re-add its condition.
The cross-process file lock serializes UI and worker operations.

A lost create acknowledgement is ambiguous: the monitor might already exist.
The app persists an uncertain-create flag **before** sending the request and will
not issue a second create. It recovers the monitor from the sidecar's healthy listing
by its description marker. If the remote monitor definitely does not exist, stop the
app/worker, verify this in Kuma (and check the sidecar cache is fresh), then clear
`uncertain_create` for that rule using SQLite and restart. Never clear it while an
operation may still be in flight. This deliberately favors no duplicate monitors
over unsafe automatic retries.

For a stuck create, update, or removal, expand the sensor's details and choose
**Clear local monitor configuration**. After confirmation this immediately deletes
only the local rule, saved monitor link, and pending/error sync state, under the same
operation lock used by the worker. It does not contact HA or Kuma or delete the sensor.
Any existing Kuma monitor becomes unmanaged: inspect and delete it manually in Kuma
before configuring the sensor again, otherwise a duplicate may be created. This
override also works for pending removals and uncertain creates; use it only when
you intentionally want to abandon the existing local configuration.

## API

- `GET /health`, `GET /ready`
- `GET /api/dashboard` returns group summaries, overall counts, sync metadata,
  and at most 50 sensors from the selected group. With no group selected,
  `monitored_only=true` lists sensors with a saved rule across all groups, including
  pending additions and removals; otherwise no sensor records are returned.
  Query parameters: `group_by` (`device`, `integration`,
  or `domain`), `group_key`, `group_search`, `search`, `monitored_only` (Boolean),
  `availability` (`all`, `missing`, or `unavailable`), `page` (1-based), and
  `limit` (1-50, default 50). `total` is the overall inventory count; `matched`
  is the filtered count for the selected group or configured landing page. The response includes the clamped
  `page`, `limit`, `groups`, `selected_group`, and `overview` counts.
- `GET /api/sensors` returns all sensors, conditions, sync metadata; `limit`/`offset` opt-in.
  This legacy/export endpoint is not used by the dashboard.
- `POST /api/sync` refreshes HA inventory and prunes deleted, unconfigured sensors
  after successful registry discovery.
- `PUT /api/sensors/<entity_id>/rule` saves `{kind, operator, value, interval}`.
  Optional `availability_check` and `value_check` Boolean fields default to true;
  at least one must be true. `value` can be omitted when `value_check` is false.
- `DELETE /api/sensors/<entity_id>/rule` queues removal.
- `DELETE /api/sensors/<entity_id>/rule/local` immediately clears only the local
  monitor configuration, with JSON body `{"confirmation":"<exact entity_id>"}`.
  Returns HTTP 200 without contacting HA or Kuma; existing remote monitors remain.
- `DELETE /api/sensors/<entity_id>` deletes the HA registry entity and its owned Kuma
  monitor, with JSON body `{"confirmation":"<exact entity_id>"}`.
- `POST /api/reconcile` applies desired state to Kuma.

Mutations require `Content-Type: application/json`; POST bodies may be `{}`.
Rule save/removal returns HTTP 202 because persistence is not proof of remote delivery.
The dashboard adds `view=dashboard` and its current query parameters to mutations,
so their responses also contain only the current page and group summaries.
Legacy callers that omit `view` retain full inventory responses.
Errors use `{status:"error", code, error}` and do not expose external response bodies.

## Browsing and cleaning up sensors

The master-detail workspace follows the searchable, sticky list / detail-pane
pattern in [miteweb](https://github.com/mayberryjp/miteweb), using its
`MainLayout.vue` 3:9 column split and sticky, viewport-height navigator, adapted
to retain the side-by-side desktop layout from 960px.
The 64px app header contains sync and theme controls.
The favicon matches the header's green Home Assistant icon from
[Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache-2.0).
Before selecting a group,
the right pane shows an inventory summary; after selection, separate cards hold
the group details and entity table. The dark palette, header branding, blue list
selection, typography, and flat card surfaces follow miteweb's `AppLayout.vue`,
`PatternList.vue`, and `DashboardView.vue`. A matching light theme remains available.
Choose Device, Integration, or Domain in the left navigator, search groups, and
select an item to open its entity table on the right. Each navigation item shows
`configured / total` on the same line as its name (for example, `0 / 4`).
Device items show the HA-reported manufacturer and model in small text underneath
the name when available. Without that metadata, the subtitle uses the integration
name (for example, `Sun integration`), or `Multiple integrations` for mixed groups.
It remains hidden only when neither device metadata nor an integration is known.
A warning icon identifies groups with missing entities; its tooltip gives the count.
The selected group's header shows its name and device or integration context,
without repeating the navigator's configured count or adding integration badges.
The entity list shows a result count only for pagination or a filtered subset,
not when displaying the complete group on one page.
Search and availability/configured-only filters on the right affect only that
group's table; they do not hide or change the selected navigation item.
The table contains sensor identity, state, healthy condition, Kuma configuration,
and **Last seen** (last successful discovery, not value change).
Select **Configure** or the existing condition to open its configuration dialog.
Only one sensor is active at a time; drafts survive closing dialogs, switching rows,
groups, and pages during the current visit. On smaller screens the group navigator
stacks above the table below 960px. The entity table grows with its rows and scrolls
with the page, without a height cap or nested vertical scrolling. Horizontal
overflow stays inside the table on narrow screens. The entity list sits directly
in the page, without an enclosing card, inset bottom padding, or rounded clipping.
**Filters** reveals configured-only/availability filters and the Kuma retry action.
Missing does not prove an entity is unused; review its state/context before deleting.

The row's chevron expands **Details**, showing HA/device metadata, known states,
request/query, and the explicit local recovery override described above.
The adjacent trash icon opens a **Cancel / Delete** confirmation
dialog, showing the sensor name and entity ID; no typing is required. Confirming
deletes that entity from HA's entity registry and removes its app-owned Kuma monitor.
The frontend sends the displayed entity ID as the API confirmation value automatically.
This requires an **administrator HA token** and working WebSocket access. It can
break automations and dashboards; it does not delete the device/integration or purge
recorder history. Active integrations may recreate the entity on subsequent discovery.
Active entities outside HA's entity registry cannot be removed with this operation.

Cleanup verifies monitor ownership and removes the managed monitor **before** HA
deletion. Kuma failures, ownership conflicts, or unresolved create acknowledgements
block HA deletion. If HA subsequently rejects deletion, the app reports partial
progress and keeps the sensor for retry (its monitor may already be removed).
An unacknowledged deletion is not reported as success. Retry resolves already-absent
monitors/registry entries without recreating monitors. Local inventory is removed
only after HA acknowledges registry removal or that the registry entry is absent.
The existing condition's **Remove** button still removes only its Kuma monitor,
leaving the HA entity and app inventory intact.

## Quality checks

```powershell
.\.venv\Scripts\ruff.exe check .; .\.venv\Scripts\mypy.exe src; .\.venv\Scripts\bandit.exe -r src; .\.venv\Scripts\pytest.exe
```

```powershell
Set-Location frontend; npm run lint; npm run typecheck; npm run test:unit; npm run build; npx playwright install chromium; npm run test:e2e
```

Tests use fake HA/Kuma services, not your live devices. Query tests evaluate the
actual generated JSONata in JavaScript at exact numeric boundaries and enum states.
Integration tests exercise database persistence, retries, and API create/update/delete.

## Standards adaptations

Based on the supplied [coding standards](https://github.com/mayberryjp/coding_standards):
Python/Bottle/Waitress, SQLAlchemy/Alembic, Pydantic settings, Vue/Vuetify/Pinia,
strict TypeScript, service-only HTTP calls, tests, and a combined non-root image.
SQLite replaces PostgreSQL; no schemas, Postgres driver, or shared database assumptions.
Timestamp strings carry the process's local timezone offset.
The combined app serves built assets directly through Bottle rather than adding a
second Nginx service. CORS wildcard is intentionally omitted for a credentialed
administration tool. One publish workflow runs quality gates for both halves
(rather than conflicting backend/frontend CI layouts). No runtime Docker env example
file is used; variables are documented inline in compose.
