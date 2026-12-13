/**
 * TinhMinhLaKey Production Build Script
 * Builds clean, zero-dev, minified, production-ready static assets to dist/
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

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
 * Deterministic CSS minifier preserving @layer order, strings, url(), calc() operator spacing & media queries.
 */
function minifyCss(css) {
  let out = '';
  let i = 0;
  const n = css.length;

  while (i < n) {
    const ch = css[i];
    // Strip CSS comments
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    // Preserve quoted strings verbatim
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += css[i++];
      while (i < n) {
        if (css[i] === '\\' && i + 1 < n) {
          out += css[i] + css[i + 1];
          i += 2;
          continue;
        }
        const c = css[i++];
        out += c;
        if (c === q) break;
      }
      continue;
    }
    // Collapse whitespace
    if (/\s/.test(ch)) {
      while (i < n && /\s/.test(css[i])) i++;
      if (i >= n) break;
      const next = css[i];
      const prev = out[out.length - 1] || '';
      // Keep space before/after identifiers, numbers, functions, combinators, or '(' (e.g. `@media (...)`, `calc(a + b)`, `and (...)`)
      if (
        prev &&
        !' \n\t{}:;,('.includes(prev) &&
        !'};,){'.includes(next)
      ) {
        // Keep space around '+' or '-' inside calc/clamp/min/max; allow removing space after ':' or ',' when safe
        if (prev === ')' && next === ':') {
          // e.g. `):hover` - wait: keep space only if descendant selector, not pseudo; in `:hover`, no space existed before
        } else if (!(prev === ':' || prev === ',')) {
          out += ' ';
        }
      } else if (prev === ')' && next !== ';' && next !== '}' && next !== ')' && next !== ',' && next !== ':') {
        out += ' ';
      }
      continue;
    }
    // Drop redundant semicolon right before '}'
    if (ch === ';') {
      let j = i + 1;
      while (j < n && (/\s/.test(css[j]) || (css[j] === '/' && css[j + 1] === '*'))) {
        if (css[j] === '/') {
          const end = css.indexOf('*/', j + 2);
          j = end === -1 ? n : end + 2;
        } else {
          j++;
        }
      }
      if (j < n && css[j] === '}') {
        i++;
        continue;
      }
    }
    // Trim space before '{', '}', ';', ',', ')'
    if ('{};,)'.includes(ch) && out.endsWith(' ')) {
      out = out.slice(0, -1);
    }
    // Preserve space before '(' in `@media (` or `and (` or `not (`
    if (ch === '(' && out.endsWith(' ')) {
      // keep space when preceded by at-rule keyword or logical operator
      if (!/(?:^|[\s,{};])(?:@media|@supports|@layer|@container|and|or|not|only)$/.test(out.slice(0, -1))) {
        out = out.slice(0, -1);
      }
    }
    out += ch;
    i++;
  }
  return out.trim();
}

/**
 * Deterministic JS minifier (state-machine tokenizer):
 * Strips comments & redundant whitespace while preserving ES Module import/export,
 * strings, nested template literals, regex literals, and ASI-safe line breaks.
 */
function minifyJs(code) {
  const n = code.length;
  let i = 0;
  let out = '';
  let prevSigType = 'start'; // 'id' | 'num' | 'close' | 'op' | 'kw_expr' | 'start'
  let prevWord = '';
  const tplBraceStack = [];
  const parenCondStack = [];
  const stmtCondWords = new Set(['if', 'while', 'for', 'with']);

  const regexPrefixWords = new Set([
    'return', 'throw', 'case', 'delete', 'void', 'typeof', 'in', 'instanceof',
    'new', 'else', 'do', 'yield', 'await', 'export', 'default', 'of'
  ]);
  const isIdentStart = (c) => /[a-zA-Z_$]/.test(c);
  const isIdentPart = (c) => /[a-zA-Z0-9_$]/.test(c);
  const needsSpaceBetween = (a, b) => {
    if (!a || !b) return false;
    if (isIdentPart(a) && isIdentPart(b)) return true;
    if ((a === '+' && b === '+') || (a === '-' && b === '-') || (a === '/' && b === '/')) return true;
    if ((a === '+' || a === '-') && (b === '+' || b === '-')) return true;
    return false;
  };

  let hadNewline = false;

  const emitPendingGap = (nextChar) => {
    if (!out) { hadNewline = false; return; }
    const last = out[out.length - 1];
    if (hadNewline) {
      // Preserve newline unless last char unambiguously continues an expression/block
      if (!';{,('.includes(last) && !'};,)'.includes(nextChar)) {
        out += '\n';
        hadNewline = false;
        return;
      }
      hadNewline = false;
      return;
    }
    if (needsSpaceBetween(last, nextChar)) {
      out += ' ';
    }
  };

  while (i < n) {
    const ch = code[i];

    // Whitespace
    if (/\s/.test(ch)) {
      if (ch === '\n' || ch === '\r') hadNewline = true;
      i++;
      continue;
    }

    // Line comment
    if (ch === '/' && code[i + 1] === '/') {
      i += 2;
      while (i < n && code[i] !== '\n' && code[i] !== '\r') i++;
      continue;
    }

    // Block comment
    if (ch === '/' && code[i + 1] === '*') {
      const end = code.indexOf('*/', i + 2);
      if (end !== -1 && code.slice(i, end).includes('\n')) hadNewline = true;
      i = end === -1 ? n : end + 2;
      continue;
    }

    // Resume template literal after `${...}`
    if (ch === '}' && tplBraceStack.length > 0 && tplBraceStack[tplBraceStack.length - 1] === 0) {
      tplBraceStack.pop();
      emitPendingGap('}');
      out += '}';
      i++;
      while (i < n) {
        const tc = code[i];
        if (tc === '\\' && i + 1 < n) { out += tc + code[i + 1]; i += 2; continue; }
        if (tc === '$' && code[i + 1] === '{') {
          out += '${';
          i += 2;
          tplBraceStack.push(0);
          prevSigType = 'op';
          prevWord = '';
          break;
        }
        out += tc;
        i++;
        if (tc === '`') {
          prevSigType = 'close';
          prevWord = '';
          break;
        }
      }
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      emitPendingGap(ch);
      const q = ch;
      out += code[i++];
      while (i < n) {
        if (code[i] === '\\' && i + 1 < n) { out += code[i] + code[i + 1]; i += 2; continue; }
        const c = code[i++];
        out += c;
        if (c === q) break;
      }
      prevSigType = 'close';
      prevWord = '';
      continue;
    }

    // Template literals
    if (ch === '`') {
      emitPendingGap('`');
      out += code[i++];
      while (i < n) {
        const tc = code[i];
        if (tc === '\\' && i + 1 < n) { out += tc + code[i + 1]; i += 2; continue; }
        if (tc === '$' && code[i + 1] === '{') {
          out += '${';
          i += 2;
          tplBraceStack.push(0);
          prevSigType = 'op';
          prevWord = '';
          break;
        }
        out += tc;
        i++;
        if (tc === '`') {
          prevSigType = 'close';
          prevWord = '';
          break;
        }
      }
      continue;
    }

    // Regex literal vs division `/`
    if (ch === '/') {
      const canBeRegex =
        prevSigType === 'start' ||
        prevSigType === 'op' ||
        prevSigType === 'kw_expr' ||
        (prevSigType === 'close' && prevWord === ')cond');
      if (canBeRegex && code[i + 1] !== '=' && code[i + 1] !== '/' && code[i + 1] !== '*') {
        // Look ahead to verify a valid same-line closing '/' exists before emitting regex
        let scan = i + 1;
        let scanInClass = false;
        let foundEnd = false;
        while (scan < n && code[scan] !== '\n' && code[scan] !== '\r') {
          const rc = code[scan++];
          if (rc === '\\' && scan < n && code[scan] !== '\n' && code[scan] !== '\r') { scan++; continue; }
          if (rc === '[') scanInClass = true;
          else if (rc === ']' && scanInClass) scanInClass = false;
          else if (rc === '/' && !scanInClass) { foundEnd = true; break; }
        }
        if (foundEnd) {
          emitPendingGap('/');
          out += code.slice(i, scan);
          i = scan;
          while (i < n && /[a-zA-Z]/.test(code[i])) out += code[i++];
          prevSigType = 'close';
          prevWord = '';
          continue;
        }
      }
    }

    // Identifiers / keywords
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < n && isIdentPart(code[end])) end++;
      const word = code.slice(i, end);
      emitPendingGap(word[0]);
      out += word;
      i = end;
      if (regexPrefixWords.has(word)) {
        prevSigType = 'kw_expr';
        prevWord = word;
      } else {
        prevSigType = 'id';
        prevWord = word;
      }
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < n && /[0-9]/.test(code[i + 1]))) {
      let end = i + 1;
      while (end < n && /[0-9a-zA-Z_.]/.test(code[end])) {
        if ((code[end] === 'e' || code[end] === 'E') && (code[end + 1] === '+' || code[end + 1] === '-')) {
          end += 2;
        } else {
          end++;
        }
      }
      const num = code.slice(i, end);
      emitPendingGap(num[0]);
      out += num;
      i = end;
      prevSigType = 'num';
      prevWord = '';
      continue;
    }

    // Punctuation / operators
    emitPendingGap(ch);
    if (ch === '(') {
      parenCondStack.push(stmtCondWords.has(prevWord));
    } else if (ch === '{' && tplBraceStack.length > 0) {
      tplBraceStack[tplBraceStack.length - 1]++;
    } else if (ch === '}' && tplBraceStack.length > 0) {
      tplBraceStack[tplBraceStack.length - 1]--;
    }

    // Track `++` / `--` vs single ops
    if ((ch === '+' && code[i + 1] === '+') || (ch === '-' && code[i + 1] === '-')) {
      out += ch + code[i + 1];
      i += 2;
      prevSigType = 'close';
      prevWord = '';
      continue;
    }

    out += ch;
    i++;
    if (ch === ')') {
      const wasCond = parenCondStack.length > 0 ? parenCondStack.pop() : false;
      prevSigType = 'close';
      prevWord = wasCond ? ')cond' : '';
    } else if (ch === ']') {
      prevSigType = 'close';
      prevWord = '';
    } else if (ch === '}') {
      prevSigType = 'op';
      prevWord = '';
    } else {
      prevSigType = 'op';
      prevWord = '';
    }
  }

  return out.trim() + '\n';
}

function runBuild() {
  console.log('🚀 Starting TinhMinhLaKey Production Build...\n');

  // 1. Static Syntax & Integrity Verification
  console.log('📦 Step 1: Validating source JavaScript syntax integrity...');
const jsFilesToCheck = Array.from(new Set([
  'js/perf-config.js',
  'js/worker.js',
  'js/app.js',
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
    execFileSync(process.execPath, ['--check', fullPath]);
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
  { src: 'quotes.js', dest: 'quotes.js' },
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

// 3a. Deterministic CSS & JS Minification in dist/
console.log('\n🗜️ Step 3a: Minifying CSS & JS assets in dist/...');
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

const jsTargets = Array.from(new Set([
  ...collectJsFiles(path.join(DIST, 'js'), 'js'),
  'quotes.js',
  'sw.js'
])).sort();
let jsRawBytes = 0;
let jsMinBytes = 0;
for (const rel of jsTargets) {
  const full = path.join(DIST, rel);
  if (!fs.existsSync(full)) continue;
  const raw = fs.readFileSync(full, 'utf8');
  const min = minifyJs(raw);
  jsRawBytes += Buffer.byteLength(raw, 'utf8');
  jsMinBytes += Buffer.byteLength(min, 'utf8');
  fs.writeFileSync(full, min, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', full]);
  } catch (err) {
    console.error(`❌ Minified JS syntax check failed for dist/${rel}:`, err.message);
    process.exit(1);
  }
}
const cssSavedPct = cssRawBytes > 0 ? (((cssRawBytes - cssMinBytes) / cssRawBytes) * 100).toFixed(1) : '0.0';
const jsSavedPct = jsRawBytes > 0 ? (((jsRawBytes - jsMinBytes) / jsRawBytes) * 100).toFixed(1) : '0.0';
console.log(`   ✅ Minified ${cssTargets.length} CSS files: ${(cssRawBytes / 1024).toFixed(1)} KB -> ${(cssMinBytes / 1024).toFixed(1)} KB (-${cssSavedPct}%)`);
console.log(`   ✅ Minified & syntax-checked ${jsTargets.length} JS files: ${(jsRawBytes / 1024).toFixed(1)} KB -> ${(jsMinBytes / 1024).toFixed(1)} KB (-${jsSavedPct}%)`);

// 3b. Stamp dynamic build hash + UTC timestamp into dist/sw.js CACHE_NAME
const hashInputs = [
  'index.html',
  'quotes.js',
  'css/style.css',
  'css/theme.css',
  'css/fonts.css',
  ...collectFilesByExt(path.join(DIST, 'fonts'), 'fonts', '.woff2'),
  'js/boot.js',
  'js/perf-config.js',
  'js/audio-config.js',
  'js/confetti.js',
  'js/app.js',
  ...collectJsFiles(path.join(ROOT, 'js/modules'), 'js/modules'),
  'js/ascii-bg.js',
  'js/db.js',
  'js/parser.js',
  'js/srs.js',
  'js/audio.js',
  'js/lofi-music.js',
  'js/worker.js',
  'data/sample-deck.json',
  'assets/cat-knight.jpg'
];
const allFilesToHash = Array.from(new Set([...hashInputs, ...listRelFilesSorted(DIST)])).sort();
const hasher = crypto.createHash('sha256');
for (const rel of allFilesToHash) {
  const distFile = path.join(DIST, rel);
  const srcFile = path.join(ROOT, rel);
  const target = fs.existsSync(distFile) ? distFile : srcFile;
  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    hasher.update(rel);
    hasher.update(fs.readFileSync(target));
  }
}
const buildHash = hasher.digest('hex').slice(0, 8);
const now = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const buildStamp = `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}`;
const { CACHE_VERSION_PREFIX } = require(path.join(ROOT, 'sw.js'));
if (!CACHE_VERSION_PREFIX || typeof CACHE_VERSION_PREFIX !== 'string') {
  console.error('❌ Build failed: CACHE_VERSION_PREFIX missing in sw.js');
  process.exit(1);
}
const distSwPath = path.join(DIST, 'sw.js');
if (fs.existsSync(distSwPath)) {
  const swRaw = fs.readFileSync(distSwPath, 'utf8');
  const stampedCacheName = `${CACHE_VERSION_PREFIX}-${buildHash}-${buildStamp}`;
  const swStamped = swRaw.replace(/const\s+CACHE_NAME\s*=\s*[^;]+;/, `const CACHE_NAME='${stampedCacheName}';`);
  if (swStamped === swRaw) {
    console.error('❌ Build failed: Failed to stamp CACHE_NAME in dist/sw.js');
    process.exit(1);
  }
  fs.writeFileSync(distSwPath, swStamped, 'utf8');
  execFileSync(process.execPath, ['--check', distSwPath]);
  console.log(`   + Stamped dist/sw.js CACHE_NAME -> ${stampedCacheName}`);
}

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
  'quotes.js',
  'css/style.css',
  'css/theme.css',
  'css/fonts.css',
  ...collectFilesByExt(path.join(ROOT, 'fonts'), 'fonts', '.woff2'),
  'js/boot.js',
  'js/app.js',
  ...collectJsFiles(path.join(ROOT, 'js/modules'), 'js/modules'),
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
if (!Array.isArray(builtStaticAssets) || builtStaticAssets.length === 0) {
  console.error('❌ Build verification failed: Could not parse STATIC_ASSETS from dist/sw.js');
  process.exit(1);
}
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
}
console.log(`   ✅ Verified all ${builtStaticAssets.length} precached STATIC_ASSETS paths exist in dist/`);

console.log('   ✅ All critical production assets confirmed in dist/\n');
console.log('==================================================');
console.log(`🎉 BUILD COMPLETED SUCCESSFULLY!`);
console.log(`   Output Directory: ${DIST}`);
console.log(`   Total Assets:     ${totalFiles} files`);
console.log(`   Bundle Size:      ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
console.log(`   Production Ready: 100% Offline-First PWA`);
console.log('==================================================\n');
}

if (require.main === module) {
  runBuild();
}

module.exports = { minifyCss, minifyJs, runBuild };
