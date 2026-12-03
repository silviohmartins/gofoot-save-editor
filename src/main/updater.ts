import { app, BrowserWindow, net, shell } from 'electron';
import electronUpdater from 'electron-updater';
import type { UpdateStatus } from '../shared/ipcTypes.js';
import { compareVersions } from '../shared/version.js';

const { autoUpdater } = electronUpdater;

const GITHUB_OWNER = 'silviohmartins';
const GITHUB_REPO = 'gofoot-save-editor';
const LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

const FIRST_CHECK_DELAY_MS = 5_000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** electron-builder's portable target sets this variable for the unpacked process. */
const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_DIR);

let status: UpdateStatus = { state: 'idle' };
let portableDownloadUrl: string | null = null;
let getWindow: () => BrowserWindow | null = () => null;

function setStatus(next: UpdateStatus): void {
  status = next;
  getWindow()?.webContents.send('update:status', next);
}

interface GithubRelease {
  tag_name: string;
  html_url: string;
  draft: boolean;
  prerelease: boolean;
  assets: { name: string; browser_download_url: string }[];
}

async function checkPortable(): Promise<void> {
  const res = await net.fetch(LATEST_RELEASE_API, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'gofoot-save-editor' },
  });
  if (!res.ok) throw new Error(`GitHub respondeu ${res.status}`);
  const release = (await res.json()) as GithubRelease;
  if (release.draft || release.prerelease) return;

  const latest = release.tag_name.replace(/^v/i, '');
  if (compareVersions(latest, app.getVersion()) <= 0) return;

  const asset = release.assets.find((a) => /portable.*\.exe$/i.test(a.name));
  portableDownloadUrl = asset?.browser_download_url ?? release.html_url ?? RELEASES_PAGE;
  setStatus({ state: 'available', mode: 'portable', version: latest });
}

function wireInstallerEvents(): void {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  autoUpdater.on('update-available', (info) => {
    setStatus({ state: 'available', mode: 'installer', version: info.version });
  });
  autoUpdater.on('download-progress', (p) => {
    const version = status.state === 'available' || status.state === 'downloading' ? status.version : '';
    setStatus({ state: 'downloading', mode: 'installer', version, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    setStatus({ state: 'ready', mode: 'installer', version: info.version });
  });
  autoUpdater.on('error', (err) => {
    console.error('[updater]', err);
    // Do not clobber a finished download with a late network error.
    if (status.state !== 'ready') setStatus({ state: 'error', message: err.message });
  });
}

async function runCheck(): Promise<void> {
  if (status.state === 'ready' || status.state === 'downloading') return;
  try {
    if (isPortable) await checkPortable();
    else await autoUpdater.checkForUpdates();
  } catch (err) {
    // Offline or rate-limited: stay quiet and retry on the next interval.
    console.error('[updater]', err);
  }
}

export function initAutoUpdater(windowGetter: () => BrowserWindow | null): void {
  getWindow = windowGetter;
  if (!app.isPackaged) return;
  if (!isPortable) wireInstallerEvents();

  setTimeout(() => void runCheck(), FIRST_CHECK_DELAY_MS);
  setInterval(() => void runCheck(), CHECK_INTERVAL_MS);
}

export function getUpdateStatus(): UpdateStatus {
  return status;
}

/**
 * Installer: quits and runs the downloaded installer (caller must clear unsaved-changes guards first).
 * Portable: opens the new portable download in the default browser.
 */
export async function applyUpdate(beforeQuit: () => Promise<boolean>): Promise<void> {
  if (status.state !== 'available' && status.state !== 'ready') return;

  if (status.mode === 'portable') {
    await shell.openExternal(portableDownloadUrl ?? RELEASES_PAGE);
    return;
  }
  if (status.state !== 'ready') return;
  if (!(await beforeQuit())) return;
  autoUpdater.quitAndInstall(false, true);
}
