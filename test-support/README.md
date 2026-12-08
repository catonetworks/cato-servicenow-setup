# Staging incident fixture endpoint

This optional test support is separate from the customer installer and release XML. It lets
StackCato create a fresh real ServiceNow incident for each live scenario without the Table API.
It requires the installed native Sync Hub capture rules and workers; it does not change their
configuration, pause synchronization, replace credentials or reset durable rows.

Build with `npm run build:test-endpoint`. Review `build/install-test-endpoint.js`, then run it as
an administrator in the target staging instance's **Scripts - Background**. It installs two
authenticated resources on the existing `cato_sync` API and defines `cato_sync.test`. Installation
leaves the endpoint disabled. Do not import a customer update set over the running integration.

Before enabling, select an existing OAuth test identity, grant only the additional `cato_sync.test`
role, and set `cato_sync.test_user` to its sys_id. Set `cato_sync.test_enabled=true` explicitly on
the staging instance. The caller must be that identity, have the role and supply a Bearer token.
The endpoint also requires enabled native sync and a configured staging fe-api gateway URL. It
returns 404 on other environments or when disabled. It grants no Table API privileges.

## Requests

`POST /api/global/cato_sync/v1/test/incidents`

Supply a fresh UUID v4 `requestId`, the configured `accountId` string and `integrationId`. Extra
fields are rejected. The server chooses the configured assignment group, native New state,
priority-5 impact/urgency inputs and test title. The UUID determines the incident sys_id and its
correlation marker. A repeat of the same request returns the same incident rather than inserting
another. The response includes the incident ID/number and the captured CREATE envelope.

Business rules create and confirm that envelope. The resource uses the same source-table enum
conversion as the native dispatcher and returns its original event ID, timestamp, revision and
snapshot. StackCato submits that exact envelope through fe-api. Native dispatch may win the race;
its duplicate result is expected and cannot create a competing source identity.

`GET /api/global/cato_sync/v1/test/incidents/{requestId}`

Returns the owned test incident's title, priority, native state, applied ticket link and latest
100 journal entries. A nonexistent request returns `INCIDENT_NOT_FOUND`; an existing incident
without the request's correlation marker returns `INCIDENT_NOT_OWNED`. No arbitrary sys_ids,
tables, queries, scripts or field updates are accepted.

Keep the account, group and integration reserved while a live run executes. Test incidents,
tickets and audit history are retained for diagnosis with unique markers. Drain failed work
before maintenance. Disable the endpoint with `cato_sync.test_enabled=false` when it is no longer
needed and remove the test role from the OAuth identity.

## Validation boundary

`npm test` includes authorization, environment, target-binding, native-capture response,
idempotency and ownership checks. These are isolated JavaScript tests. Installing the resource,
the instance's OAuth scope restrictions and a fresh live round trip must be verified separately.
