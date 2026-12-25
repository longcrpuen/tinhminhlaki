/**
 * TinhMinhLaKey Production Build Script
 * Builds clean, zero-dev, minified, production-ready static assets to dist/
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DB_SUBMODULE_FILES = [
  'js/db/db-migration.js',
  'js/db/db-media.js',
  'js/db/db-entities.js',
  'js/db/db-queries.js',
  'js/db/db-backup.js'
];

function collectFilesByExt(dir, relPrefix, ext) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...collectFilesByExt(path.join(dir, entry.name), rel, ext));
    } else if (entry.isFile() && entry.name.endsWith(ext)) {
      out.push(rel);
    }
  }
  return out.sort();
}

function collectJsFiles(dir, relPrefix = 'js') {
  return collectFilesByExt(dir, relPrefix, '.js');
}

function listRelFilesSorted(baseDir, relPrefix = '') {
  const results = [];
  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    const full = path.join(baseDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listRelFilesSorted(full, rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results.sort();
}

/**
 * AST-accurate CSS minifier backed by esbuild (preserves @layer order, descendant selectors, strings, calc()).
 */
function minifyCss(css) {
  return esbuild.transformSync(css, {
    loader: 'css',
    minify: true,
    target: ['es2020']
  }).code.trim();
}

/**
 * AST-accurate JS minifier backed by esbuild (preserves ESM import/export, strings, templates, regex).
 */
function minifyJs(code, sourcefile = 'input.js') {
  return esbuild.transformSync(code, {
    loader: 'js',
    minify: true,
    target: ['es2020'],
    sourcefile
  }).code.trim() + '\n';
}

/**
 * Validate JS/ESM syntax via esbuild parser (Node 18/20/22+ compatible without --experimental flags).
 */
function validateJsSyntax(code, sourcefile = 'input.js') {
  esbuild.transformSync(code, {
    loader: 'js',
    target: ['es2020'],
    sourcefile
  });
}

function runBuild() {
  console.log('🚀 Starting TinhMinhLaKey Production Build...\n');

  // 1. Static Syntax & Integrity Verification
  console.log('📦 Step 1: Validating source JavaScript syntax integrity...');
const jsFilesToCheck = Array.from(new Set([
  'js/perf-config.js',
  'js/worker.js',
  'js/app.js',
  ...DB_SUBMODULE_FILES,
  'js/db.js',
  'js/parser.js',
  'js/srs.js',
  'js/audio.js',
  'js/audio-config.js',
  'js/confetti.js',
  'js/lofi-music.js',
  'js/ascii-bg.js',
  ...collectJsFiles(path.join(ROOT, 'js')),
  'quotes.js',
  'sw.js',
  'server.js'
]));

for (const relPath of jsFilesToCheck) {
  const fullPath = path.join(ROOT, relPath);
  if (!fs.existsSync(fullPath)) {
    console.error(`❌ Missing critical file: ${relPath}`);
    process.exit(1);
  }
  try {
    validateJsSyntax(fs.readFileSync(fullPath, 'utf8'), relPath);
  } catch (err) {
    console.error(`❌ Syntax error in ${relPath}:`, err.message);
    process.exit(1);
  }
}
console.log('   ✅ All source JS files passed syntax validation.\n');

// 2. Prepare Clean dist/ Directory
console.log('📁 Step 2: Preparing dist/ directory...');
if (fs.existsSync(DIST)) {
  fs.rmSync(DIST, { recursive: true, force: true });
}
fs.mkdirSync(DIST, { recursive: true });

// 3. Copy Production Assets
console.log('📋 Step 3: Copying production runtime assets...');

function copyRecursiveSync(src, dest) {
  const exists = fs.existsSync(src);
  const stats = exists && fs.statSync(src);
  const isDirectory = exists && stats.isDirectory();
  if (isDirectory) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    fs.readdirSync(src).forEach((childItemName) => {
      copyRecursiveSync(path.join(src, childItemName), path.join(dest, childItemName));
    });
  } else {
    fs.copyFileSync(src, dest);
  }
}

const assetsToCopy = [
  { src: 'index.html', dest: 'index.html' },
  { src: 'manifest.json', dest: 'manifest.json' },
  { src: 'robots.txt', dest: 'robots.txt' },
  { src: 'sw.js', dest: 'sw.js' },
  { src: '_headers', dest: '_headers' },
  { src: '_redirects', dest: '_redirects', optional: true },
  { src: 'meo.png', dest: 'meo.png' },
  { src: 'assets', dest: 'assets' },
  { src: 'css', dest: 'css' },
  { src: 'fonts', dest: 'fonts' },
  { src: 'js', dest: 'js' },
  { src: 'lib', dest: 'lib' },
  { src: 'icons', dest: 'icons' },
  { src: 'backgrounds', dest: 'backgrounds' },
  { src: 'data', dest: 'data' }
];

for (const item of assetsToCopy) {
  const srcPath = path.join(ROOT, item.src);
  const destPath = path.join(DIST, item.dest);
  if (fs.existsSync(srcPath)) {
    copyRecursiveSync(srcPath, destPath);
    console.log(`   + Copied ${item.src} -> dist/${item.dest}`);
  } else if (!item.optional) {
    console.warn(`   ⚠️ Warning: Asset not found: ${item.src}`);
  }
}

// Remove unbundled ESM sources and DB submodules from dist/ before generating single bundles
fs.rmSync(path.join(DIST, 'js', 'app.js'), { force: true });
fs.rmSync(path.join(DIST, 'js', 'modules'), { recursive: true, force: true });
fs.rmSync(path.join(DIST, 'js', 'db'), { recursive: true, force: true });

// 3a. Bundle ESM entry (js/app.js + js/modules/*.js + quotes.js), combine DB submodules into dist/js/db.js & Minify CSS/JS
console.log('\n🗜️ Step 3a: Bundling ESM app, combining DB modules & minifying CSS/JS assets in dist/...');
const bundleOutPath = path.join(DIST, 'js', 'app.bundle.js');
esbuild.buildSync({
  entryPoints: [path.join(ROOT, 'js', 'app.js')],
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020'],
  outfile: bundleOutPath
});
validateJsSyntax(fs.readFileSync(bundleOutPath, 'utf8'), 'dist/js/app.bundle.js');
const bundleBytes = fs.statSync(bundleOutPath).size;
console.log(`   + Bundled js/app.js -> dist/js/app.bundle.js (${(bundleBytes / 1024).toFixed(1)} KB, ${bundleBytes} B)`);

const dbBundleSources = [...DB_SUBMODULE_FILES, 'js/db.js'].map((rel) =>
  fs.readFileSync(path.join(ROOT, rel), 'utf8')
);
const dbCombinedMin = minifyJs(dbBundleSources.join('\n'), 'js/db.js');
const distDbPath = path.join(DIST, 'js', 'db.js');
fs.writeFileSync(distDbPath, dbCombinedMin, 'utf8');
validateJsSyntax(dbCombinedMin, 'dist/js/db.js');
const dbBundleBytes = fs.statSync(distDbPath).size;
console.log(`   + Combined ${DB_SUBMODULE_FILES.length + 1} DB files -> dist/js/db.js (${(dbBundleBytes / 1024).toFixed(1)} KB, ${dbBundleBytes} B)`);

const distIndexPath = path.join(DIST, 'index.html');
const distIndexRaw = fs.readFileSync(distIndexPath, 'utf8');
let strippedDbTags = 0;
let distIndexRewritten = distIndexRaw.replace(
  /\s*<script\s+src=["']\.\/js\/db\/db-[a-z-]+\.js["']\s*><\/script>/gi,
  () => {
    strippedDbTags++;
    return '';
  }
);
distIndexRewritten = distIndexRewritten.replace(
  /<script\s+type=["']module["']\s+src=["']\.\/js\/app\.js["']\s*><\/script>/i,
  '<script type="module" src="./js/app.bundle.js"></script>'
);
if (
  strippedDbTags !== DB_SUBMODULE_FILES.length ||
  /\.\/js\/db\/db-/i.test(distIndexRewritten) ||
  !distIndexRewritten.includes('./js/app.bundle.js') ||
  !distIndexRewritten.includes('./js/db.js')
) {
  console.error('❌ Build failed: Failed to rewrite DB/app script tags cleanly in dist/index.html');
  process.exit(1);
}
fs.writeFileSync(distIndexPath, distIndexRewritten, 'utf8');

const cssTargets = collectFilesByExt(path.join(DIST, 'css'), 'css', '.css');
let cssRawBytes = 0;
let cssMinBytes = 0;
for (const rel of cssTargets) {
  const full = path.join(DIST, rel);
  const raw = fs.readFileSync(full, 'utf8');
  const min = minifyCss(raw);
  cssRawBytes += Buffer.byteLength(raw, 'utf8');
  cssMinBytes += Buffer.byteLength(min, 'utf8');
  fs.writeFileSync(full, min, 'utf8');
}

const jsTargets = collectJsFiles(path.join(DIST, 'js'), 'js')
  .filter((rel) => rel !== 'js/app.bundle.js' && rel !== 'js/db.js')
  .sort();
let jsRawBytes = 0;
let jsMinBytes = 0;
for (const rel of jsTargets) {
  const full = path.join(DIST, rel);
  if (!fs.existsSync(full)) continue;
  const raw = fs.readFileSync(full, 'utf8');
  const min = minifyJs(raw, rel);
  jsRawBytes += Buffer.byteLength(raw, 'utf8');
  jsMinBytes += Buffer.byteLength(min, 'utf8');
  fs.writeFileSync(full, min, 'utf8');
  try {
    validateJsSyntax(min, `dist/${rel}`);
  } catch (err) {
    console.error(`❌ Minified JS syntax check failed for dist/${rel}:`, err.message);
    process.exit(1);
  }
}
const cssSavedPct = cssRawBytes > 0 ? (((cssRawBytes - cssMinBytes) / cssRawBytes) * 100).toFixed(1) : '0.0';
const jsSavedPct = jsRawBytes > 0 ? (((jsRawBytes - jsMinBytes) / jsRawBytes) * 100).toFixed(1) : '0.0';
console.log(`   ✅ Minified ${cssTargets.length} CSS files: ${(cssRawBytes / 1024).toFixed(1)} KB -> ${(cssMinBytes / 1024).toFixed(1)} KB (-${cssSavedPct}%)`);
console.log(`   ✅ Minified & syntax-checked ${jsTargets.length} classic JS files: ${(jsRawBytes / 1024).toFixed(1)} KB -> ${(jsMinBytes / 1024).toFixed(1)} KB (-${jsSavedPct}%)`);

// 3b. Rewrite dist/sw.js STATIC_ASSETS for bundled app, stamp dynamic build hash, and minify dist/sw.js
const swModulePath = path.join(ROOT, 'sw.js');
delete require.cache[require.resolve(swModulePath)];
const {
  CACHE_VERSION_PREFIX,
  STATIC_ASSETS: SOURCE_STATIC_ASSETS,
  EXTRA_BOOT_ASSETS: SOURCE_EXTRA_BOOT_ASSETS = []
} = require(swModulePath);
if (!CACHE_VERSION_PREFIX || typeof CACHE_VERSION_PREFIX !== 'string') {
  console.error('❌ Build failed: CACHE_VERSION_PREFIX missing in sw.js');
  process.exit(1);
}
if (!Array.isArray(SOURCE_STATIC_ASSETS) || SOURCE_STATIC_ASSETS.length === 0) {
  console.error('❌ Build failed: STATIC_ASSETS missing in sw.js');
  process.exit(1);
}

const extractLocalBootAssetsFromHtml = (html) => {
  const assets = new Set();
  const re = /<(?:script\b[^>]*\bsrc|link\b[^>]*\bhref)=["'](\.[^"']+)["']/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const clean = m[1].split('?')[0].split('#')[0];
    if (clean.startsWith('./')) assets.add(clean);
  }
  return Array.from(assets).sort();
};

const sourcePrecacheSet = new Set([...SOURCE_STATIC_ASSETS, ...SOURCE_EXTRA_BOOT_ASSETS]);
const requiredSourceBootAssets = Array.from(new Set([
  ...extractLocalBootAssetsFromHtml(distIndexRaw),
  './js/worker.js',
  './js/csv-parser.js',
  ...DB_SUBMODULE_FILES.map((f) => `./${f}`),
  ...collectJsFiles(path.join(ROOT, 'js', 'modules'), 'js/modules').map((f) => `./${f}`)
]));
const missingSourcePrecache = requiredSourceBootAssets.filter((a) => !sourcePrecacheSet.has(a));
if (missingSourcePrecache.length > 0) {
  console.error(`❌ Build verification failed: Source sw.js precache is missing required offline boot assets: ${missingSourcePrecache.join(', ')}`);
  process.exit(1);
}
for (const assetUrl of sourcePrecacheSet) {
  const cleanRel = assetUrl === './' || assetUrl === '/'
    ? 'index.html'
    : assetUrl.replace(/^\.\//, '').replace(/^\//, '').split('?')[0];
  const fullPath = path.resolve(ROOT, cleanRel);
  if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
    console.error(`❌ Build verification failed: Source sw.js precache entry "${assetUrl}" does not exist on disk`);
    process.exit(1);
  }
}

const prodStaticAssets = [];
let insertedBundle = false;
for (const entry of SOURCE_STATIC_ASSETS) {
  if (entry === './js/app.js') {
    if (!insertedBundle) {
      prodStaticAssets.push('./js/app.bundle.js');
      insertedBundle = true;
    }
    continue;
  }
  if (entry === './quotes.js' || entry.startsWith('./js/modules/') || entry.startsWith('./js/db/')) {
    continue;
  }
  if (!prodStaticAssets.includes(entry)) {
    prodStaticAssets.push(entry);
  }
}
if (!insertedBundle) {
  prodStaticAssets.push('./js/app.bundle.js');
}

const distSwPath = path.join(DIST, 'sw.js');
const rawSw = fs.readFileSync(distSwPath, 'utf8');
let swAssetsRewritten = rawSw.replace(
  /const\s+STATIC_ASSETS\s*=\s*\[[\s\S]*?\];/,
  `const STATIC_ASSETS = ${JSON.stringify(prodStaticAssets, null, 2)};`
);
if (swAssetsRewritten === rawSw) {
  console.error('❌ Build failed: Failed to rewrite STATIC_ASSETS in dist/sw.js');
  process.exit(1);
}
if (/const\s+EXTRA_BOOT_ASSETS\s*=\s*\[[\s\S]*?\];/.test(swAssetsRewritten)) {
  swAssetsRewritten = swAssetsRewritten.replace(
    /const\s+EXTRA_BOOT_ASSETS\s*=\s*\[[\s\S]*?\];/,
    'const EXTRA_BOOT_ASSETS = [];'
  );
}
fs.writeFileSync(distSwPath, swAssetsRewritten, 'utf8');

const allFilesToHash = listRelFilesSorted(DIST);
const hasher = crypto.createHash('sha256');
for (const rel of allFilesToHash) {
  const target = path.join(DIST, rel);
  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    hasher.update(rel);
    hasher.update(fs.readFileSync(target));
  }
}
const buildHash = hasher.digest('hex').slice(0, 8);
const now = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const buildStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}`;
const stampedCacheName = `${CACHE_VERSION_PREFIX}-${buildHash}-${buildStamp}`;
const swStamped = swAssetsRewritten.replace(
  /const\s+CACHE_NAME\s*=\s*[^;]+;/,
  `const CACHE_NAME = '${stampedCacheName}';`
);
if (swStamped === swAssetsRewritten) {
  console.error('❌ Build failed: Failed to stamp CACHE_NAME in dist/sw.js');
  process.exit(1);
}
const swMinified = minifyJs(swStamped, 'dist/sw.js');
fs.writeFileSync(distSwPath, swMinified, 'utf8');
validateJsSyntax(swMinified, 'dist/sw.js');
console.log(`   + Rewrote STATIC_ASSETS (${prodStaticAssets.length} entries) & stamped dist/sw.js CACHE_NAME -> ${stampedCacheName}`);

// 4. Calculate stats and verify dist integrity
let totalFiles = 0;
let totalBytes = 0;
function walkDir(dir) {
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      walkDir(full);
    } else {
      totalFiles++;
      totalBytes += stat.size;
    }
  }
}
walkDir(DIST);

// 5. Verify Critical Output Files
console.log('\n🔍 Step 4: Verifying build outputs...');
const criticalChecks = [
  'index.html',
  'manifest.json',
  'robots.txt',
  'sw.js',
  '_headers',
  'css/style.css',
  'css/theme.css',
  'css/fonts.css',
  ...collectFilesByExt(path.join(ROOT, 'fonts'), 'fonts', '.woff2'),
  'js/boot.js',
  'js/app.bundle.js',
  'js/ascii-bg.js',
  'js/db.js',
  'js/parser.js',
  'lib/katex/katex.min.js',
  'icons/icon-192.png',
  'meo.png',
  'assets/cat-knight.jpg'
];

for (const chk of criticalChecks) {
  const checkPath = path.join(DIST, chk);
  if (!fs.existsSync(checkPath)) {
    console.error(`❌ Build verification failed: Missing dist/${chk}`);
    process.exit(1);
  }
}

// 6. Verify every precached asset in built dist/sw.js STATIC_ASSETS exists in dist/
const builtSwCode = fs.readFileSync(distSwPath, 'utf8');
const swSandbox = { module: { exports: {} } };
swSandbox.exports = swSandbox.module.exports;
vm.runInNewContext(builtSwCode, swSandbox, { filename: distSwPath });
const builtStaticAssets = swSandbox.module.exports.STATIC_ASSETS;
const builtExtraBootAssets = Array.isArray(swSandbox.module.exports.EXTRA_BOOT_ASSETS)
  ? swSandbox.module.exports.EXTRA_BOOT_ASSETS
  : [];
if (!Array.isArray(builtStaticAssets) || builtStaticAssets.length === 0) {
  console.error('❌ Build verification failed: Could not parse STATIC_ASSETS from dist/sw.js');
  process.exit(1);
}
if (
  !builtStaticAssets.includes('./js/app.bundle.js') ||
  builtStaticAssets.includes('./js/app.js') ||
  builtStaticAssets.includes('./quotes.js') ||
  builtStaticAssets.some((u) => u.startsWith('./js/modules/') || u.startsWith('./js/db/')) ||
  builtExtraBootAssets.length > 0
) {
  console.error('❌ Build verification failed: dist/sw.js STATIC_ASSETS must include ./js/app.bundle.js and exclude unbundled ESM/DB submodule files');
  process.exit(1);
}
const requiredDistBootAssets = Array.from(new Set([
  ...extractLocalBootAssetsFromHtml(distIndexRewritten),
  './js/worker.js'
]));
const missingDistPrecache = requiredDistBootAssets.filter((a) => !builtStaticAssets.includes(a));
if (missingDistPrecache.length > 0) {
  console.error(`❌ Build verification failed: dist/sw.js STATIC_ASSETS is missing required dist/ boot assets: ${missingDistPrecache.join(', ')}`);
  process.exit(1);
}
if (fs.existsSync(path.join(DIST, 'js', 'db'))) {
  console.error('❌ Build verification failed: dist/js/db/ directory must not exist in production build');
  process.exit(1);
}
if (fs.existsSync(path.join(DIST, 'js', 'modules'))) {
  console.error('❌ Build verification failed: dist/js/modules/ directory must not exist in production build');
  process.exit(1);
}
const precachedSeen = new Set();
let precacheBytes = 0;
for (const assetUrl of builtStaticAssets) {
  const cleanRel = assetUrl === './' || assetUrl === '/'
    ? 'index.html'
    : assetUrl.replace(/^\.\//, '').replace(/^\//, '').split('?')[0];
  const targetPath = path.resolve(DIST, cleanRel);
  const relCheck = path.relative(DIST, targetPath);
  if (
    relCheck.startsWith('..') ||
    path.isAbsolute(relCheck) ||
    !fs.existsSync(targetPath) ||
    !fs.statSync(targetPath).isFile()
  ) {
    console.error(`❌ Build verification failed: Precached STATIC_ASSETS entry "${assetUrl}" does not exist in dist/`);
    process.exit(1);
  }
  if (!precachedSeen.has(cleanRel)) {
    precachedSeen.add(cleanRel);
    precacheBytes += fs.statSync(targetPath).size;
  }
}
console.log(`   ✅ Verified all ${builtStaticAssets.length} precached STATIC_ASSETS paths exist in dist/ (${(precacheBytes / 1024).toFixed(2)} KB / ${(precacheBytes / 1024 / 1024).toFixed(2)} MB)`);

console.log('   ✅ All critical production assets confirmed in dist/\n');
console.log('==================================================');
console.log(`🎉 BUILD COMPLETED SUCCESSFULLY!`);
console.log(`   Output Directory: ${DIST}`);
console.log(`   Total Assets:     ${totalFiles} files`);
console.log(`   Bundle Size:      ${(totalBytes / 1024 / 1024).toFixed(2)} MB (app.bundle.js: ${(bundleBytes / 1024).toFixed(2)} KB)`);
console.log(`   Precache Size:    ${(precacheBytes / 1024).toFixed(2)} KB (${precacheBytes} B, ${precachedSeen.size} unique files)`);
console.log(`   Production Ready: 100% Offline-First PWA`);
console.log('==================================================\n');
}

if (require.main === module) {
  runBuild();
}

module.exports = { minifyCss, minifyJs, validateJsSyntax, runBuild };
