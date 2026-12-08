(function process(request, response) {
    response.setHeader('Content-Type', 'application/json');
    function property(name) { return String(gs.getProperty('cato_sync.' + name, '')); }
    function fail(status, code) { response.setStatus(status); response.setBody({code: code}); }
    var gateway = property('gateway_url');
    if (property('test_enabled') !== 'true' || property('enabled') !== 'true'
        || !/^https:\/\/api\.cc\.sta-[a-z0-9-]+\.catonet\.works\/api\/v1\/graphql2?$/.test(gateway)) {
        fail(404, 'TEST_ENDPOINT_DISABLED'); return;
    }
    if (!property('test_user') || String(gs.getUserID()) !== property('test_user')
        || !gs.hasRole('cato_sync.test') || String(request.getHeader('Authorization') || '').indexOf('Bearer ') !== 0) {
        fail(403, 'FORBIDDEN'); return;
    }
    try {
        if (Number(request.getHeader('Content-Length') || 0) > 4096) { fail(413, 'PAYLOAD_TOO_LARGE'); return; }
        var lookup = request.pathParams && request.pathParams.requestId;
        var input = lookup ? {requestId: String(lookup)} : request.body.data;
        if (!input || Object.keys(input).some(function (key) { return ['requestId', 'accountId', 'integrationId'].indexOf(key) < 0; })
            || typeof input.requestId !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(input.requestId)) {
            fail(400, 'INVALID_REQUEST'); return;
        }
        if (!lookup && (input.accountId !== property('account_id') || input.integrationId !== property('integration_id'))) {
            fail(409, 'TARGET_MISMATCH'); return;
        }
        var id = input.requestId.replace(/-/g, '');
        var owner = 'stackcato-live:' + input.requestId;
        var incident = new GlideRecord('incident');
        var created = false;
        if (!incident.get(id)) {
            if (lookup) { fail(404, 'INCIDENT_NOT_FOUND'); return; }
            var states = JSON.parse(property('state_profile'));
            var priorities = JSON.parse(property('priority_profile'));
            if (!/^[a-f0-9]{32}$/.test(property('assignment_group')) || !states.NEW || !priorities['5']
                || !priorities['5'].impact || !priorities['5'].urgency) throw new Error('FIXTURE_NOT_CONFIGURED');
            incident.initialize();
            incident.setValue('sys_id', id);
            incident.setValue('correlation_id', owner);
            incident.setValue('assignment_group', property('assignment_group'));
            incident.setValue('short_description', (property('title_prefix') || '[SYNC-HUB]') + ' StackCato live ' + input.requestId);
            incident.setValue('description', 'Synthetic staging integration test ' + input.requestId);
            incident.setValue('state', states.NEW);
            incident.setValue('impact', priorities['5'].impact);
            incident.setValue('urgency', priorities['5'].urgency);
            if (!incident.insert() || !incident.get(id)) throw new Error('INCIDENT_CREATION_FAILED');
            created = true;
        }
        if (String(incident.getValue('correlation_id')) !== owner) { fail(409, 'INCIDENT_NOT_OWNED'); return; }
        var state = new GlideRecord('u_cato_sync_state');
        if (!state.get('u_key', id) || !state.getValue('u_create_event')) throw new Error('SOURCE_CAPTURE_MISSING');
        var outbox = new GlideRecord('u_cato_sync_outbox');
        if (!outbox.get('u_key', String(state.getValue('u_create_event'))) || String(outbox.getValue('u_record')) !== id
            || !new CatoSyncHub().flag(outbox.getValue('u_confirmed'))) throw new Error('SOURCE_CAPTURE_MISSING');
        var event = JSON.parse(String(outbox.getValue('u_payload')));
        if (event.kind !== 'CREATE' || event.integrationId !== property('integration_id') || event.source.recordId !== id)
            throw new Error('SOURCE_CAPTURE_MISMATCH');
        if (event.source.table !== 'incident') throw new Error('SOURCE_CAPTURE_MISMATCH');
        event.source.table = 'INCIDENT';
        var result = {accountId: property('account_id'), integrationId: property('integration_id'), created: created,
            incident: {id: id, number: String(incident.getValue('number')), title: String(incident.getValue('short_description')),
                priority: String(incident.getValue('priority')), state: String(incident.getValue('state'))},
            event: event, ticketId: String(state.getValue('u_ticket_id') || ''),
            nextSequence: Number(state.getValue('u_next_sequence') || 1)};
        if (lookup) {
            result.comments = [];
            var journals = new GlideRecord('sys_journal_field');
            journals.addQuery('element_id', id); journals.addQuery('name', 'incident');
            journals.orderByDesc('sys_created_on'); journals.setLimit(100); journals.query();
            while (journals.next()) result.comments.push({id: String(journals.getUniqueValue()),
                visibility: journals.getValue('element') === 'comments' ? 'PUBLIC' : 'PRIVATE', body: String(journals.getValue('value') || '')});
        }
        response.setStatus(created ? 201 : 200); response.setBody(result);
    } catch (error) {
        fail(409, 'TEST_INCIDENT_NOT_READY');
    }
})(request, response);
