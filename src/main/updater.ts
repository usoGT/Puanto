// Windows otomatik güncelleme: GitHub Releases'taki (usoGT/Puanto) son sürümü denetler, arka planda indirir,
// bitince "yeniden başlat" diye sorar. "Sonra" denirse uygulama kapanırken kurulur.
// Yalnızca kurulu (paketlenmiş) Windows uygulamasında çalışır; geliştirme, testler ve taşınabilir kullanımda kapalıdır.
import { app, dialog, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export function setupAutoUpdate(getWindow: () => BrowserWindow | null) {
  if (!app.isPackaged || process.platform !== 'win32' || process.env.EROMEC_DATA_DIR || process.env.PORTABLE_EXECUTABLE_FILE) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (e) => console.error('[Puanto] güncelleme:', e?.message ?? e));

  let asked = false;
  autoUpdater.on('update-downloaded', (info) => {
    if (asked) return;
    asked = true;
    const win = getWindow();
    const opts = {
      type: 'info' as const,
      title: 'Güncelleme hazır',
      message: `Puanto'nun yeni sürümü (${info.version}) indirildi.`,
      detail: 'Şimdi yeniden başlatınca kurulur. "Sonra" dersen uygulamayı kapattığında kendiliğinden kurulur.',
      buttons: ['Şimdi yeniden başlat', 'Sonra'],
      defaultId: 0,
      cancelId: 1,
    };
    void (win ? dialog.showMessageBox(win, opts) : dialog.showMessageBox(opts)).then(({ response }) => {
      if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true));
    });
  });

  const check = () => void autoUpdater.checkForUpdates().catch((e) => console.error('[Puanto] güncelleme denetimi:', e?.message ?? e));
  check();
  setInterval(check, CHECK_EVERY_MS).unref();
}
