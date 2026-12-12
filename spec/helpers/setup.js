import path from 'node:path';
import {fileURLToPath} from 'node:url';
import reporters from 'jasmine-reporters';
import 'mock-local-storage';

var junitReporter = new reporters.JUnitXmlReporter({
  savePath: path.join(path.dirname(fileURLToPath(import.meta.url)),
    '..', 'junitresults'),
  consolidateAll: false
});
jasmine.getEnv().addReporter(junitReporter);

/* Needed for tests which interact with the local storage. */
afterEach(localStorage.clear);
