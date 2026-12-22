const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const path = require('node:path');
const os = require('node:os');
const { promises: fs } = require('node:fs');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
// Use the full 7-Zip build: 7za.exe is a reduced standalone binary and does not
// include the RAR handlers. The portable build copies 7z.exe and 7z.dll to resources/7zip,
// so startup does not depend on resolving a package from inside app.asar.
const path7z = app.isPackaged
  ? path.join(process.resourcesPath, '7zip', '7z.exe')
  : require('7zip-bin-full').path7z;

const execFileAsync = promisify(execFile);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif']);
const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;
const MAX_IMAGE_BYTES = 256 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 1024 * 1024 * 1024;
const MAX_IMAGE_COUNT = 5000;

protocol.registerSchemesAsPrivileged([{
  scheme: 'app',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return ({
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json',
    '.wasm': 'application/wasm',
    '.onnx': 'application/octet-stream',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2'
  })[ext] || 'application/octet-stream';
}

async function serveApp(request) {
  const url = new URL(request.url);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.resolve(DIST_DIR, '.' + pathname);
  if (filePath !== DIST_DIR && !filePath.startsWith(DIST_DIR + path.sep)) {
    return new Response('Forbidden', { status: 403 });
  }
  try {
    const data = await fs.readFile(filePath);
    return new Response(data, { headers: { 'Content-Type': contentType(filePath), 'Cache-Control': 'no-store' } });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

async function listImages(root) {
  const found = [];
  async function visit(dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile() && IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        found.push(full);
        if (found.length > MAX_IMAGE_COUNT) throw new Error('RAR archive contains too many image files.');
      }
    }
  }
  await visit(root);
  return found.sort((a, b) => path.relative(root, a).localeCompare(path.relative(root, b), undefined, { numeric: true, sensitivity: 'base' }));
}

ipcMain.handle('archive:extract-rar', async (_event, archiveData) => {
  if (!(archiveData instanceof ArrayBuffer) && !ArrayBuffer.isView(archiveData)) {
    throw new Error('Invalid RAR archive payload.');
  }
  const bytes = Buffer.from(archiveData instanceof ArrayBuffer ? new Uint8Array(archiveData) : archiveData);
  if (bytes.length < 7 || bytes.length > MAX_ARCHIVE_BYTES) throw new Error('RAR archive size is invalid or exceeds 1 GB.');
  const signature = bytes.subarray(0, 7);
  const isRar4 = signature.subarray(0, 6).equals(Buffer.from([0x52,0x61,0x72,0x21,0x1a,0x07])) && signature[6] === 0x00;
  const isRar5 = signature.subarray(0, 7).equals(Buffer.from([0x52,0x61,0x72,0x21,0x1a,0x07,0x01]));
  if (!isRar4 && !isRar5) throw new Error('File signature is not a supported RAR archive.');

  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'xteink-rar-'));
  const archivePath = path.join(tempRoot, 'input.rar');
  const outputDir = path.join(tempRoot, 'extracted');
  await fs.mkdir(outputDir);
  try {
    await fs.writeFile(archivePath, bytes);
    await execFileAsync(path7z, ['x', archivePath, '-o' + outputDir, '-y', '-bd', '-bso0', '-bsp0'], {
      windowsHide: true, timeout: 180000, maxBuffer: 16 * 1024 * 1024
    });
    const files = await listImages(outputDir);
    const results = [];
    let totalBytes = 0;
    for (const filePath of files) {
      const stat = await fs.stat(filePath);
      if (stat.size > MAX_IMAGE_BYTES) throw new Error('An extracted image exceeds 256 MB.');
      totalBytes += stat.size;
      if (totalBytes > MAX_TOTAL_IMAGE_BYTES) throw new Error('Extracted images exceed 1 GB in total.');
      const data = await fs.readFile(filePath);
      const relativeName = path.relative(outputDir, filePath).split(path.sep).join('/');
      const exactBuffer = Uint8Array.from(data).buffer;
      results.push({ name: relativeName, data: exactBuffer });
    }
    return results;
  } catch (error) {
    const detail = error && error.message ? error.message : String(error);
    throw new Error('Could not extract CBR/RAR archive: ' + detail);
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 820,
    minHeight: 620,
    backgroundColor: '#0f172a',
    title: 'XTEink Tools',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  if (!app.isPackaged) {
    win.loadURL('http://127.0.0.1:3000');
    win.webContents.openDevTools({ mode: 'detach' });
  } else {
    win.loadURL('app://bundle/index.html');
  }
}

app.whenReady().then(() => {
  protocol.handle('app', serveApp);
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
