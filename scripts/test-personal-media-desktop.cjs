const { app, BrowserWindow, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
app.setAppPath(root);
const output = path.join(root, 'release/device-films-20260926');
fs.mkdirSync(output, { recursive: true });
process.env.SALI_DESKTOP_USER_DATA = path.join(output, `test-profile-${Date.now()}`);
process.env.SALI_DESKTOP_PORT = '3329';
process.env.SALI_DESKTOP_SMOKE = '0';
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: ['C:/Users/PC/Downloads/Cars_II_2011_Rus_Video_BDRemux/BDMV'] });
require('../desktop/main.cjs');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const timeout = setTimeout(() => { console.error('Desktop local library test timed out'); app.exit(1); }, 90000);
app.whenReady().then(async () => {
  try {
    let win;
    for (let n = 0; n < 120; n++) {
      win = BrowserWindow.getAllWindows().find(w => !w.isDestroyed());
      if (win && await win.webContents.executeJavaScript('Boolean(document.querySelector(\'[aria-label="Cihazımdaki Filmler"]\'))').catch(() => false)) break;
      await wait(500);
    }
    assert.ok(win);
    await win.webContents.executeJavaScript('document.querySelector(\'[aria-label="Cihazımdaki Filmler"]\').click()');
    await wait(800);
    assert.ok(await win.webContents.executeJavaScript('document.body.innerText.includes("İlk filmini ekle")'));
    await win.webContents.executeJavaScript('Array.from(document.querySelectorAll("button")).find(b => b.textContent.trim() === "Klasör ekle").click()');
    let ready = false;
    for (let n = 0; n < 60; n++) {
      ready = await win.webContents.executeJavaScript('document.body.innerText.includes("Cars II 2011")');
      if (ready) break;
      await wait(500);
    }
    assert.ok(ready, 'Imported Blu-ray file card must appear');
    const state = await win.webContents.executeJavaScript(`({ title: document.querySelector('h1')?.textContent, overflow: document.documentElement.scrollWidth > innerWidth, text: document.body.innerText.slice(-1800) })`);
    assert.equal(state.overflow, false);
    fs.writeFileSync(path.join(output, 'desktop.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript('Array.from(document.querySelectorAll("button")).find(b => b.textContent.includes("Cars II 2011")).click()');
    let overlay, snapshot;
    for (let n = 0; n < 60; n++) {
      overlay = BrowserWindow.getAllWindows().find(w => w !== win && !w.isDestroyed());
      snapshot = overlay ? await overlay.webContents.executeJavaScript('window.saliPlayer?.getStatus()').catch(() => null) : null;
      if (snapshot?.duration > 600 && snapshot?.position > 0) break;
      await wait(500);
    }
    assert.ok(snapshot?.active, 'Native player must start from the personal library card');
    assert.ok(snapshot?.tracks?.some(t => t.type === 'audio'), 'Audio tracks must remain available');
    await overlay.webContents.executeJavaScript('window.saliPlayer.command("seek-absolute", 600)');
    for (let n = 0; n < 30; n++) {
      snapshot = await overlay.webContents.executeJavaScript('window.saliPlayer.getStatus()');
      if (snapshot.position >= 599 && !snapshot.buffering) break;
      await wait(500);
    }
    assert.ok(snapshot.position >= 599 && !snapshot.buffering, 'Ten-minute local seek must resolve');
    await wait(1500);
    const list = await fetch('http://127.0.0.1:3329/api/personal-media').then(r => r.json());
    assert.ok(list.items[0].positionMs >= 599000, 'Native overlay must persist the local resume point');
    state.nativePlayback = { position: snapshot.position, duration: snapshot.duration, audioTracks: snapshot.tracks.filter(t => t.type === 'audio').length, subtitleTracks: snapshot.tracks.filter(t => t.type === 'sub').length, savedPositionMs: list.items[0].positionMs };
    await win.webContents.executeJavaScript('window.saliDesktop.stopNative()');
    fs.writeFileSync(path.join(output, 'desktop-ui-test.json'), JSON.stringify({ ok: true, ...state }, null, 2));
    console.log('Personal media desktop UI and real IPC folder import passed.');
    clearTimeout(timeout);
    app.exit(0);
  } catch (error) { console.error(error); clearTimeout(timeout); app.exit(1); }
});
