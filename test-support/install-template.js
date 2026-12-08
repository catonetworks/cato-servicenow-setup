(function installTestEndpoint() {
    if (!gs.hasRole('admin')) throw new Error('ADMIN_REQUIRED');
    var api = new GlideRecord('sys_ws_definition');
    if (!api.get('service_id', 'cato_sync')) throw new Error('INSTALL_SYNC_HUB_FIRST');
    var role = new GlideRecord('sys_user_role');
    if (!role.get('name', 'cato_sync.test')) { role.initialize(); role.setValue('name', 'cato_sync.test'); role.setValue('description', 'Create and inspect owned staging Sync Hub test incidents only'); if (!role.insert()) throw new Error('TEST_ROLE_INSTALL_FAILED'); }
    var source = /* INCIDENT_RESOURCE */;
    [{name: 'Create staging test incident', method: 'POST', path: '/v1/test/incidents'},
        {name: 'Inspect staging test incident', method: 'GET', path: '/v1/test/incidents/{requestId}'}].forEach(function (definition) {
        var resource = new GlideRecord('sys_ws_operation');
        resource.addQuery('web_service_definition', api.getUniqueValue()); resource.addQuery('name', definition.name); resource.query();
        var existing = resource.next();
        if (!existing) { resource.initialize(); resource.setValue('web_service_definition', api.getUniqueValue()); resource.setValue('name', definition.name); }
        resource.setValue('active', true); resource.setValue('http_method', definition.method); resource.setValue('relative_path', definition.path);
        resource.setValue('requires_authentication', true); resource.setValue('requires_acl_authorization', false);
        resource.setValue('operation_script', source);
        if (!(existing ? resource.update() : resource.insert())) throw new Error('TEST_RESOURCE_INSTALL_FAILED');
    });
    if (!gs.getProperty('cato_sync.test_enabled')) gs.setProperty('cato_sync.test_enabled', 'false');
    gs.info('Staging test resources installed. Assign cato_sync.test and set cato_sync.test_user before explicitly enabling cato_sync.test_enabled.');
})();
