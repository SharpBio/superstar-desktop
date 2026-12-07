'use strict';

/**
 * Cross-platform launcher for the Electron app.
 *
 * It prefers an existing `node_modules/electron/dist` install, then falls back
 * to Electron's zip cache (handy on offline Windows machines), and finally
 * prints a short instruction instead of a cryptic MODULE_NOT_FOUND error.
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ELECTRON_DIR = path.join(ROOT, 'node_modules', 'electron');
const DIST_DIR = path.join(ELECTRON_DIR, 'dist');

function platformExecutable() {
  if (process.platform === 'win32') return path.join(DIST_DIR, 'electron.exe');
  if (process.platform === 'darwin') {
    return path.join(DIST_DIR, 'Electron.app', 'Contents', 'MacOS', 'Electron');
  }
  return path.join(DIST_DIR, 'electron');
}

function writeShim(version = '33.4.11') {
  fs.mkdirSync(ELECTRON_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(ELECTRON_DIR, 'package.json'),
    JSON.stringify({ name: 'electron', version, main: 'index.js' }, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(ELECTRON_DIR, 'index.js'),
    "const path = require('path');\nmodule.exports = path.join(__dirname, 'dist', process.platform === 'win32' ? 'electron.exe' : process.platform === 'darwin' ? 'Electron.app/Contents/MacOS/Electron' : 'electron');\n",
    'utf8'
  );
  const binDir = path.join(ROOT, 'node_modules', '.bin');
  fs.mkdirSync(binDir, { recursive: true });
  if (process.platform === 'win32') {
    fs.writeFileSync(
      path.join(binDir, 'electron.cmd'),
      '@echo off\r\n"%~dp0\\..\\electron\\dist\\electron.exe" %*\r\n',
      'utf8'
    );
  }
}

function findCachedZip() {
  const candidates = [];
  const preferred = (() => {
    try {
      return require(path.join(ROOT, 'package.json')).devDependencies.electron || '';
    } catch (_) {
      return '';
    }
  })();
  if (process.platform === 'win32') {
    const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    const cacheRoot = path.join(local, 'electron', 'Cache');
    if (fs.existsSync(cacheRoot)) {
      for (const entry of fs.readdirSync(cacheRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const dir = path.join(cacheRoot, entry.name);
        for (const file of fs.readdirSync(dir)) {
          if (/^electron-v.*-win32-x64\.zip$/i.test(file)) candidates.push(path.join(dir, file));
        }
      }
    }
    const npmCache = path.join(local, 'npm-cache');
    if (fs.existsSync(npmCache)) {
      // Not worth walking cacache; the electron cache above is the common case.
    }
  }
  candidates.sort((a, b) => {
    const va = (a.match(/electron-v([\d.]+)/) || [])[1] || '0';
    const vb = (b.match(/electron-v([\d.]+)/) || [])[1] || '0';
    if (preferred && va === preferred) return -1;
    if (preferred && vb === preferred) return 1;
    return vb.localeCompare(va, undefined, { numeric: true });
  });
  return candidates[0] || null;
}

function extractZip(zip) {
  fs.mkdirSync(DIST_DIR, { recursive: true });
  console.log('[launcher] 正在从本地缓存解压 Electron：', zip);
  if (process.platform === 'win32') {
    const result = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath '${zip.replace(/'/g, "''")}' -DestinationPath '${DIST_DIR.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'inherit' }
    );
    if (result.status !== 0) throw new Error('解压 Electron 失败');
  } else {
    const result = spawnSync('unzip', ['-q', '-o', zip, '-d', DIST_DIR], { stdio: 'inherit' });
    if (result.status !== 0) throw new Error('解压 Electron 失败');
  }
  const version = (zip.match(/electron-v([\d.]+)/) || [])[1] || '33.4.11';
  writeShim(version);
}

function ensureElectron() {
  let executable = platformExecutable();
  if (fs.existsSync(executable)) return executable;
  if (process.env.SUPERSTAR_ELECTRON && fs.existsSync(process.env.SUPERSTAR_ELECTRON)) {
    return process.env.SUPERSTAR_ELECTRON;
  }
  const zip = findCachedZip();
  if (zip) {
    extractZip(zip);
    executable = platformExecutable();
    if (fs.existsSync(executable)) return executable;
  }
  throw new Error(
    '未找到 Electron。请先运行：\n' +
      '  npm install\n' +
      '或在有网络的机器上执行 `npm install` 后把 node_modules/electron 复制到本目录。'
  );
}

function runElectron(executable, appArgs, extraSwitches, retryCount) {
  const args = [...extraSwitches, ROOT, ...appArgs];
  console.log('[launcher] Electron:', executable, extraSwitches.join(' '));
  const startedAt = Date.now();
  const child = spawn(executable, args, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ELECTRON_DISABLE_SECURITY_WARNINGS: 'true' },
  });
  child.on('exit', (code, signal) => {
    // Chromium can fail during GPU/sandbox initialisation on locked-down or
    // remote machines. Retry once in compatibility mode when that happens
    // quickly; a normal app close returns code 0 and never retries.
    const quickUnexpectedExit = Date.now() - startedAt < 15000 && code !== 0;
    if (quickUnexpectedExit && retryCount < 1 && process.env.SUPERSTAR_NO_SANDBOX !== '1') {
      console.warn(
        '\n[launcher] Electron 在当前环境中因图形/沙箱初始化失败退出，' +
          '正在使用兼容模式（--no-sandbox --disable-gpu）重试一次...\n'
      );
      runElectron(executable, appArgs, ['--no-sandbox', '--disable-gpu'], retryCount + 1);
      return;
    }
    if (signal) process.kill(process.pid, signal);
    else process.exit(code ?? 0);
  });
}

function main() {
  const installOnly = process.argv.includes('--install-only');
  let executable;
  try {
    executable = ensureElectron();
  } catch (error) {
    console.error('\n[launcher] ' + error.message + '\n');
    process.exit(1);
  }
  if (installOnly) {
    console.log('[launcher] Electron 运行时已就绪:', executable);
    return;
  }
  const appArgs = process.argv.slice(2).filter((arg) => arg !== '--install-only');
  const switches = [];
  if (process.env.SUPERSTAR_NO_SANDBOX === '1') {
    switches.push('--no-sandbox');
    // Frameless Electron can crash on some restricted/remote desktops when the
    // GPU process cannot initialise; this switch is the documented workaround.
    if (process.env.SUPERSTAR_DISABLE_GPU !== '0') switches.push('--disable-gpu');
  }
  if (process.env.SUPERSTAR_DISABLE_GPU === '1') switches.push('--disable-gpu');
  runElectron(executable, appArgs, switches, 0);
}

main();