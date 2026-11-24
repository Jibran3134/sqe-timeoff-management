// Assessment-only adapter: baseline source and lockfile stay unchanged.
const Module = require('module');
const path = require('path');
const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'sqlite3') return load.call(this, path.join(__dirname, 'node_modules/sqlite3'), parent, isMain);
  return load.call(this, request, parent, isMain);
};
const config = require('../timeoff-management-application/config/db.json');
config.development.storage = path.join(__dirname, 'assessment.sqlite');
