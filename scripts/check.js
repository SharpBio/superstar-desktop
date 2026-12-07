'use strict';

/* Project self-check: JS syntax, Python byte-compilation, offline tests. */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let failed = false;

function run(command, args, label) {
  process.stdout.write(`\n▶ ${label}\n`);
  const result = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit' });
  if (result.status !== 0) {
    failed = true;
    console.error(`✖ ${label} 失败（exit=${result.status}）`);
  } else {
    console.log(`✔ ${label}`);
  }
}

function walk(dir, extension) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'data') continue;
      files.push(...walk(full, extension));
    } else if (entry.name.endsWith(extension)) {
      files.push(full);
    }
  }
  return files;
}

const jsFiles = [
  ...walk(path.join(ROOT, 'renderer', 'js'), '.js'),
  ...walk(path.join(ROOT, 'electron'), '.js'),
  ...walk(path.join(ROOT, 'scripts'), '.js'),
];

for (const file of jsFiles) {
  const result = spawnSync(process.execPath, ['--check', file], { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    failed = true;
    console.error(`✖ JS 语法错误: ${path.relative(ROOT, file)}\n${result.stderr || ''}`);
  }
}
if (!failed) console.log(`✔ JS 语法检查通过（${jsFiles.length} 个文件）`);

const pyFiles = walk(path.join(ROOT, 'backend'), '.py');
const pyCompile = spawnSync('python', ['-m', 'py_compile', ...pyFiles], { cwd: ROOT, stdio: 'inherit' });
if (pyCompile.status !== 0) {
  failed = true;
  console.error('✖ Python 编译检查失败');
} else {
  console.log(`✔ Python 编译检查通过（${pyFiles.length} 个文件）`);
}

run('python', ['tests/test_engine.py'], '离线学习引擎测试');
run('python', ['tests/test_server.py'], '离线 API 集成测试');

if (failed) {
  console.error('\n检查未通过。');
  process.exit(1);
}
console.log('\n全部检查通过。');