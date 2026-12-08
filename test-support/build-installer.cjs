const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(__dirname, 'incident-resource.js'), 'utf8');
const installer = fs.readFileSync(path.join(__dirname, 'install-template.js'), 'utf8')
  .replace('/* INCIDENT_RESOURCE */', JSON.stringify(source));
new vm.Script(installer);
fs.mkdirSync(path.join(root, 'build'), {recursive: true});
fs.writeFileSync(path.join(root, 'build/install-test-endpoint.js'), installer);
console.log('build/install-test-endpoint.js');
