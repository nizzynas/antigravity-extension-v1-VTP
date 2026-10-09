const fs   = require('fs');
const path = require('path');

const BUILT_PATCH = path.join(__dirname, '..', 'dist', 'claude-code-patch.js');

if (!fs.existsSync(BUILT_PATCH)) {
  console.error('\nERROR: ' + BUILT_PATCH + ' is missing. Run "npm run build" first; the script patches with what the build produced.\n');
  process.exit(1);
}

module.exports = require(BUILT_PATCH);
