'use strict';

const { app, BrowserWindow, Menu, ipcMain, dialog, shell, safeStorage } = require('electron');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const IS_DEV = !app.isPackaged;
const VERSION = require(path.join(ROOT, 'package.json')).version;

/** @type {BrowserWindow | null} */
let mainWindow = null;
let backendProc = null;
let backendInfo = null;
let backendReadyPromise = null;
let resolveBackendReady = null;
let rejectBackendReady = null;
let quitting = false;
let lastBackendError = '';
const backendLogTail = [];
const backendLogFile = () => path.join(getDataDir(), 'backend.log');
const iconPath = path.join(ROOT, 'renderer', 'assets', 'logo.png');

function getDataDir() {
  if (process.env.SUPERSTAR_DATA_DIR) return path.resolve(process.env.SUPERSTAR_DATA_DIR);
  return IS_DEV ? path.join(ROOT, 'data') : app.getPath('userData');
}

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (error) {
    // The app must still open; the backend will report the real error.
    console.error('mkdir failed', dir, error);
  }
}

function appendBackendLog(line) {
  const text = String(line || '').replace(/\u001b\[[0-9;]*m/g, '');
  backendLogTail.push(text);
  while (backendLogTail.length > 400) backendLogTail.shift();
  try {
    fs.appendFileSync(backendLogFile(), text + '\n', 'utf8');
  } catch (_) {
    /* ignore logging failures */
  }
}

function findPython() {
  const candidates = [];
  const runtimeRoot = app.isPackaged ? process.resourcesPath : ROOT;
  if (process.env.SUPERSTAR_PYTHON) candidates.push(process.env.SUPERSTAR_PYTHON);
  if (process.platform === 'win32') {
    candidates.push(path.join(runtimeRoot, '.venv', 'Scripts', 'python.exe'));
    candidates.push(path.join(runtimeRoot, 'venv', 'Scripts', 'python.exe'));
    candidates.push('python.exe');
    candidates.push('python');
    candidates.push('py');
  } else {
    candidates.push(path.join(runtimeRoot, '.venv', 'bin', 'python'));
    candidates.push('python3');
    candidates.push('python');
  }
  for (const candidate of candidates) {
    if (candidate.includes(path.sep) && !fs.existsSync(candidate)) continue;
    return candidate;
  }
  return 'python';
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitForHealth(url, token, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  const headers = { 'X-App-Token': token };
  while (Date.now() < deadline) {
    if (backendProc && backendProc.exitCode !== null) {
      throw new Error(`后端进程已退出（exit=${backendProc.exitCode}）\n${lastBackendError.slice(-1500)}`);
    }
    try {
      const response = await fetch(`${url}/api/health`, { headers, signal: AbortSignal.timeout(1200) });
      if (response.ok) return await response.json();
    } catch (_) {
      /* backend still booting */
    }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`后端启动超时。\n${lastBackendError.slice(-2000)}`);
}

async function startBackend() {
  if (backendProc) {
    try {
      backendProc.kill();
    } catch (_) {
      /* ignore */
    }
    backendProc = null;
  }
  backendInfo = null;
  lastBackendError = '';
  backendLogTail.length = 0;
  backendReadyPromise = new Promise((resolve, reject) => {
    resolveBackendReady = resolve;
    rejectBackendReady = reject;
  });

  const dataDir = getDataDir();
  ensureDir(dataDir);
  const port = await getFreePort();
  const token = crypto.randomBytes(24).toString('hex');
  const backendRoot = app.isPackaged ? process.resourcesPath : ROOT;
  const bundledBackend = path.join(backendRoot, 'backend-runtime', 'superstar-backend.exe');
  const useBundled = app.isPackaged && fs.existsSync(bundledBackend);
  const command = useBundled ? bundledBackend : findPython();
  const entry = path.join(backendRoot, 'backend', 'server.py');
  const args = useBundled
    ? ['--port', String(port), '--token', token, '--data-dir', dataDir]
    : ['-u', entry, '--port', String(port), '--token', token, '--data-dir', dataDir];

  if (!useBundled && !fs.existsSync(entry)) {
    throw new Error(`找不到后端入口：${entry}`);
  }

  appendBackendLog(`[launcher] ${new Date().toISOString()} starting ${command} ${args.join(' ')}`);
  let proc;
  try {
    proc = spawn(command, args, {
      cwd: backendRoot,
      windowsHide: true,
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        PYTHONUNBUFFERED: '1',
        SUPERSTAR_DATA_DIR: dataDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    lastBackendError = `无法启动后端：${error.message}`;
    rejectBackendReady(new Error(lastBackendError));
    throw error;
  }

  backendProc = proc;
  proc.stdout.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    appendBackendLog(text);
  });
  proc.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8');
    lastBackendError = text;
    appendBackendLog(text);
  });
  proc.on('error', (error) => {
    if (proc !== backendProc) return;
    lastBackendError = `无法启动后端（${command}）：${error.message}`;
    appendBackendLog(`[launcher] ${lastBackendError}`);
    if (rejectBackendReady) rejectBackendReady(new Error(lastBackendError));
    sendBackendEvent({ type: 'error', message: lastBackendError, log: backendLogTail.slice(-40).join('\n') });
  });
  proc.on('exit', (code, signal) => {
    appendBackendLog(`[launcher] backend exited code=${code} signal=${signal}`);
    if (proc !== backendProc) return; // old process replaced by a restart
    backendProc = null;
    if (!quitting) {
      sendBackendEvent({
        type: 'error',
        message: `后端服务已退出（code=${code}）。${lastBackendError ? '\n' + lastBackendError.slice(-1200) : ''}`,
        log: backendLogTail.slice(-42).join('\n'),
      });
      if (rejectBackendReady) rejectBackendReady(new Error(lastBackendError || `后端退出 code=${code}`));
      rejectBackendReady = null;
    }
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  let health;
  try {
    health = await waitForHealth(baseUrl, token);
  } catch (error) {
    if (rejectBackendReady) rejectBackendReady(error);
    rejectBackendReady = null;
    try {
      if (proc) proc.kill();
    } catch (_) {
      /* ignore */
    }
    throw error;
  }
  backendInfo = {
    url: baseUrl,
    token,
    version: VERSION,
    dataDir,
    python: useBundled ? 'bundled' : findPython(),
    health,
  };
  if (resolveBackendReady) resolveBackendReady(backendInfo);
  resolveBackendReady = null;
  rejectBackendReady = null;
  appendBackendLog(`[launcher] backend ready at ${baseUrl}`);
  sendBackendEvent({ type: 'ready', info: publicInfo() });
  return backendInfo;
}

function publicInfo() {
  return {
    backendUrl: backendInfo ? backendInfo.url : null,
    token: backendInfo ? backendInfo.token : null,
    version: VERSION,
    dataDir: getDataDir(),
    platform: process.platform,
    isPackaged: app.isPackaged,
    health: backendInfo ? backendInfo.health : null,
  };
}

function sendBackendEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('backend:event', payload);
  }
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function credentialsPath() {
  return path.join(getDataDir(), 'credentials.json');
}

function saveCredentials(payload) {
  const file = credentialsPath();
  if (!payload || !payload.remember || !payload.username) {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch (_) {
      /* ignore */
    }
    return { ok: true, saved: false };
  }
  const data = { username: payload.username, password: payload.password || '' };
  if (safeStorage.isEncryptionAvailable()) {
    const encrypted = safeStorage.encryptString(JSON.stringify(data)).toString('base64');
    writeJson(file, { v: 1, encrypted: true, data: encrypted, savedAt: Date.now() });
    return { ok: true, saved: true, encrypted: true };
  }
  // Never write a plaintext password when OS encryption is unavailable.
  writeJson(file, { v: 1, encrypted: false, username: data.username, savedAt: Date.now() });
  return { ok: true, saved: true, encrypted: false };
}

function getCredentials() {
  const record = readJson(credentialsPath(), null);
  if (!record) return { ok: true, credentials: null };
  if (!record.encrypted) {
    return { ok: true, credentials: { username: record.username || '', password: '' }, encrypted: false };
  }
  if (!safeStorage.isEncryptionAvailable()) {
    return { ok: false, credentials: null, error: '系统加密不可用，无法读取已保存的密码' };
  }
  try {
    const plain = safeStorage.decryptString(Buffer.from(record.data, 'base64'));
    const data = JSON.parse(plain);
    return { ok: true, credentials: data, encrypted: true };
  } catch (error) {
    return { ok: false, credentials: null, error: `读取保存的账号失败：${error.message}` };
  }
}

function loadWindowState() {
  const defaults = { width: 1440, height: 920 };
  try {
    const state = readJson(path.join(getDataDir(), 'window-state.json'), defaults);
    if (state.width < 1080) state.width = 1080;
    if (state.height < 720) state.height = 720;
    return state;
  } catch (_) {
    return defaults;
  }
}

function saveWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const bounds = mainWindow.getBounds();
    writeJson(path.join(getDataDir(), 'window-state.json'), {
      width: bounds.width,
      height: bounds.height,
      x: bounds.x,
      y: bounds.y,
      maximized: mainWindow.isMaximized(),
    });
  } catch (_) {
    /* ignore */
  }
}

// Keep Chromium's profile next to the app data so the app is portable and does
// not depend on a writable roaming profile (important on locked-down machines).
const chromiumProfile = path.join(getDataDir(), "chromium");
ensureDir(getDataDir());
ensureDir(chromiumProfile);
try {
  app.setPath("userData", getDataDir());
  app.setPath("sessionData", chromiumProfile);
} catch (error) {
  console.warn("无法设置 Electron 数据目录", error);
}
app.commandLine.appendSwitch("user-data-dir", chromiumProfile);

function createWindow() {
  const state = loadWindowState();
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1080,
    minHeight: 720,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#080b16',
    icon: iconPath,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  const demo = process.argv.includes('--demo');
  const routeArg = process.argv.find((arg) => arg.startsWith('--route='));
  const query = {};
  if (demo) query.demo = '1';
  if (routeArg) query.route = routeArg.split('=')[1];

  mainWindow.loadFile(path.join(ROOT, 'renderer', 'index.html'), { query });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    if (state.maximized) mainWindow.maximize();
  });

  mainWindow.on('resize', saveWindowState);
  mainWindow.on('move', saveWindowState);
  mainWindow.on('close', saveWindowState);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const current = mainWindow.webContents.getURL();
    if (url !== current) event.preventDefault();
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      mainWindow.webContents.toggleDevTools();
    }
  });

  // Automated screenshot hook used by the UI smoke test.
  const shotArg = process.argv.find((arg) => arg.startsWith('--screenshot='));
  const shotDelayArg = process.argv.find((arg) => arg.startsWith('--screenshot-delay='));
  const shotDelay = Math.max(1000, Number(shotDelayArg ? shotDelayArg.split('=')[1] : 3500) || 3500);
  if (shotArg) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const image = await mainWindow.webContents.capturePage();
          const target = path.resolve(ROOT, shotArg.split('=')[1] || 'shot.png');
          fs.writeFileSync(target, image.toPNG());
          console.log('SCREENSHOT_SAVED', target);
        } catch (error) {
          console.error('SCREENSHOT_FAILED', error);
        }
        app.quit();
      }, shotDelay);
    });
  }
}

function registerIpc() {
  ipcMain.handle('app:info', async () => {
    if (!backendInfo && backendReadyPromise) {
      try {
        await backendReadyPromise;
      } catch (error) {
        return { ...publicInfo(), error: error.message };
      }
    }
    return publicInfo();
  });
  ipcMain.handle('backend:restart', async () => {
    try {
      await startBackend();
      return { ok: true, ...publicInfo() };
    } catch (error) {
      return { ok: false, error: error.message, log: backendLogTail.slice(-60).join('\n') };
    }
  });
  ipcMain.handle('backend:log', () => ({ log: backendLogTail.join('\n') }));
  ipcMain.handle('credentials:get', () => getCredentials());
  ipcMain.handle('credentials:save', (_event, payload) => saveCredentials(payload));
  ipcMain.handle('credentials:clear', () => {
    try {
      const file = credentialsPath();
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch (_) {
      /* ignore */
    }
    return { ok: true };
  });
  ipcMain.handle('window:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow && mainWindow.close());
  ipcMain.handle('window:is-maximized', () => Boolean(mainWindow && mainWindow.isMaximized()));
  ipcMain.handle('app:open-data-dir', () => shell.openPath(getDataDir()));
  ipcMain.handle('app:open-log', () => shell.openPath(backendLogFile()));
  ipcMain.handle('app:open-external', (_event, url) => {
    if (/^https?:\/\//i.test(String(url || ''))) return shell.openExternal(url);
    return false;
  });
  ipcMain.handle('app:show-message', async (_event, payload) => {
    const result = await dialog.showMessageBox(mainWindow, {
      type: payload?.type || 'info',
      title: payload?.title || 'SuperStar',
      message: payload?.message || '',
      detail: payload?.detail || '',
      buttons: ['确定'],
      noLink: true,
    });
    return result.response;
  });
}

async function bootstrap() {
  const gotLock = process.env.SUPERSTAR_ALLOW_MULTI === '1' ? true : app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  Menu.setApplicationMenu(null);
  ensureDir(getDataDir());
  registerIpc();

  // Start loading the UI immediately so the user sees the boot screen, then
  // start the Python sidecar in parallel.
  createWindow();
  try {
    await startBackend();
  } catch (error) {
    appendBackendLog(`[launcher] failed to start backend: ${error.stack || error.message}`);
    sendBackendEvent({
      type: 'error',
      message: `后端服务启动失败：${error.message}`,
      log: backendLogTail.slice(-60).join('\n'),
    });
  }
}

app.whenReady().then(bootstrap).catch((error) => {
  dialog.showErrorBox('SuperStar 启动失败', String(error?.stack || error));
  app.quit();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

app.on('before-quit', () => {
  quitting = true;
  saveWindowState();
  if (backendProc) {
    try {
      backendProc.kill();
    } catch (_) {
      /* ignore */
    }
  }
});