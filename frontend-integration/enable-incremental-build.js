/* Patch the existing BHARTI generator to add/update records without deleting old HTML pages. */
const fs = require('fs');
const file = 'scripts/build.js';
if (!fs.existsSync(file)) throw new Error('Run this from the root of the BHARTI website repository; scripts/build.js was not found.');
let source = fs.readFileSync(file, 'utf8');
const cleanup = /  for \(const t of TYPES\) \{\n    const dir = path\.join\(ROOT, t\.type\);\n    fs\.mkdirSync\(dir, \{ recursive: true \}\);\n    for \(const f of fs\.readdirSync\(dir\)\) if \(f\.endsWith\('\.html'\)\) fs\.unlinkSync\(path\.join\(dir, f\)\);\n  \}/;
if (cleanup.test(source)) {
  source = source.replace(cleanup, "  // Incremental mode: preserve existing detail pages; only write/update slugs present in data JSON.\n  for (const t of TYPES) fs.mkdirSync(path.join(ROOT, t.type), { recursive: true });");
} else if (!source.includes('Incremental mode: preserve existing detail pages')) {
  throw new Error('Could not find the expected detailPages cleanup block. No file was changed.');
}
const calls = 'home(); listings(); searchPage(); categoryPages(); detailPages(); staticPages(); sitemapAnd404(); misc();';
if (source.includes(calls)) {
  source = source.replace(calls, "if (process.env.BHARTI_INCREMENTAL === '1') {\n  detailPages();\n} else {\n  home(); listings(); searchPage(); categoryPages(); detailPages(); staticPages(); sitemapAnd404(); misc();\n}");
} else if (!source.includes("process.env.BHARTI_INCREMENTAL === '1'")) {
  throw new Error('Could not find the expected build entrypoint. No file was changed.');
}
fs.writeFileSync(file, source);
console.log('BHARTI build.js patched for safe incremental mode. Existing listing and detail HTML pages will be preserved.');
