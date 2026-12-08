const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const source = fs.readFileSync('test-support/incident-resource.js', 'utf8');

function fixture() {
  const properties = {'cato_sync.test_enabled': 'true', 'cato_sync.enabled': 'true',
    'cato_sync.gateway_url': 'https://api.cc.sta-fixture.catonet.works/api/v1/graphql2',
    'cato_sync.test_user': 'test-user', 'cato_sync.account_id': '123', 'cato_sync.integration_id': crypto.randomUUID(),
    'cato_sync.assignment_group': 'a'.repeat(32), 'cato_sync.state_profile': '{"NEW":"1"}',
    'cato_sync.priority_profile': '{"5":{"impact":"3","urgency":"3"}}'};
  const database = {incident: [], u_cato_sync_state: [], u_cato_sync_outbox: [], sys_journal_field: []};
  let inserts = 0;
  class Record {
    constructor(table) { this.table = table; this.filters = []; }
    get(key, value) { this.row = database[this.table].find(row => String(row[value === undefined ? 'sys_id' : key]) === String(value === undefined ? key : value)); return !!this.row; }
    initialize() { this.row = {}; }
    setValue(key, value) { if (key !== 'sys_id') this.row[key] = value; }
    setNewGuidValue(value) { this.row.sys_id = value; }
    getValue(key) { return this.row[key] ?? ''; }
    getUniqueValue() { return this.row.sys_id; }
    insert() {
      assert.equal(this.table, 'incident'); inserts++;
      if (!this.row.sys_id) this.row.sys_id = crypto.randomUUID().replace(/-/g, '');
      this.row.number = 'INC-TEST'; this.row.priority = '5'; database.incident.push(this.row);
      const event = {schemaVersion: 1, integrationId: properties['cato_sync.integration_id'],
        eventId: 'native:' + crypto.randomUUID(), kind: 'CREATE', occurredAt: '2026-01-01T00:00:00Z',
        source: {instance: 'https://fixture.service-now.com', table: 'incident', recordId: this.row.sys_id, revision: 0},
        fields: {title: this.row.short_description, description: this.row.description, priority: 5, state: 'NEW'}};
      database.u_cato_sync_state.push({u_key: this.row.sys_id, u_create_event: event.eventId, u_next_sequence: 1});
      database.u_cato_sync_outbox.push({u_key: event.eventId, u_record: this.row.sys_id, u_confirmed: 'true', u_payload: JSON.stringify(event)});
      return this.row.sys_id;
    }
    addQuery(key, value) { this.filters.push([key, value]); }
    orderByDesc() { }
    setLimit() { }
    query() { this.matches = database[this.table].filter(row => this.filters.every(([k, v]) => row[k] === v)); }
    next() { this.row = this.matches.shift(); return !!this.row; }
  }
  const settings = {user: 'test-user', role: true, bearer: true};
  function call(body, lookup) {
    const response = {setHeader() {}, setStatus(status) { this.status = status; }, setBody(body) { this.body = JSON.parse(JSON.stringify(body)); }};
    vm.runInNewContext(source, {gs: {getProperty: (name, fallback) => properties[name] ?? fallback,
      getUserID: () => settings.user, hasRole: () => settings.role}, GlideRecord: Record,
      CatoSyncHub: function() { this.flag = value => value === 'true'; },
      request: {pathParams: lookup ? {requestId: lookup} : {}, body: {data: body},
        getHeader: name => name === 'Authorization' && settings.bearer ? 'Bearer inert-test' : ''}, response});
    return response;
  }
  const input = () => ({requestId: crypto.randomUUID(), accountId: properties['cato_sync.account_id'], integrationId: properties['cato_sync.integration_id']});
  return {properties, database, settings, call, input, inserts: () => inserts};
}

test('test endpoint stays disabled outside explicitly enabled staging', () => {
  for (const change of [{'cato_sync.test_enabled': 'false'}, {'cato_sync.enabled': 'false'},
    {'cato_sync.gateway_url': 'https://api.catonetworks.com/api/v1/graphql2'}]) {
    const f = fixture(); Object.assign(f.properties, change);
    assert.equal(f.call(f.input()).status, 404); assert.equal(f.inserts(), 0);
  }
});
test('test endpoint rejects other identities, absent roles and non-bearer authentication before writes', () => {
  for (const settings of [{user: 'another-user'}, {role: false}, {bearer: false}]) {
    const f = fixture(); Object.assign(f.settings, settings);
    assert.equal(f.call(f.input()).status, 403); assert.equal(f.inserts(), 0);
  }
});
test('test endpoint rejects foreign targets and arbitrary incident fields', () => {
  for (const change of [{accountId: '456'}, {integrationId: crypto.randomUUID()}, {assignment_group: 'forged'}, {requestId: '../incident'}]) {
    const f = fixture(); assert.ok(f.call({...f.input(), ...change}).status >= 400); assert.equal(f.inserts(), 0);
  }
});
test('each new request creates a native incident and returns its exact captured transport envelope', () => {
  const f = fixture(); const input = f.input(); const first = f.call(input); const second = f.call(f.input());
  assert.equal(first.status, 201); assert.equal(second.status, 201); assert.equal(f.inserts(), 2);
  assert.notEqual(first.body.incident.id, second.body.incident.id);
  assert.equal(first.body.incident.id, input.requestId.replace(/-/g, ''));
  const captured = JSON.parse(f.database.u_cato_sync_outbox[0].u_payload); captured.source.table = 'INCIDENT';
  assert.deepEqual(first.body.event, captured);
});
test('retrying one request cannot create another incident or source identity', () => {
  const f = fixture(); const input = f.input(); const first = f.call(input); const repeated = f.call(input);
  assert.equal(repeated.status, 200); assert.equal(repeated.body.created, false); assert.equal(f.inserts(), 1);
  assert.deepEqual(repeated.body.event, first.body.event);
});
test('inspection only exposes incidents owned by a test request', () => {
  const f = fixture(); const input = f.input(); f.call(input);
  assert.equal(f.call(null, input.requestId).status, 200);
  f.database.incident[0].correlation_id = 'unrelated-record';
  assert.equal(f.call(null, input.requestId).status, 409);
  assert.equal(f.call(null, crypto.randomUUID()).status, 404);
  assert.equal(f.inserts(), 1);
});
