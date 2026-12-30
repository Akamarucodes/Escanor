// Settings > Chat backup in the desktop app (P231): Download chats writes a file into the Downloads folder, Restore chats adds the chats of such a file.
// The app does the reading and writing (src-tauri/src/backup.rs); the file is the same as the browser version's, so a backup moves between the two.
export const MAX_FILE_BYTES = 256 * 1024 * 1024;

const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
const count = (r) => plural(r.chats, 'chat') + ' (' + plural(r.messages, 'message') + ')';
const two = (n) => (n < 10 ? '0' : '') + n;

export function createBackupController({ download, restore, input, status, invoke, busy, reload, now, log }) {
  let working = false;
  const say = (text) => { status.textContent = text; };
  const waiting = () => { if (!busy()) return false; say('Wait for the reply to finish, then restore.'); return true; };
  // One at a time: the buttons are off while the app is writing or reading.
  async function run(failed, work) {
    if (working) return;
    working = true; download.disabled = restore.disabled = true;
    try { await work(); }
    catch (e) { say(failed(String((e && e.message) || e))); log('backup', e); }
    finally { working = false; download.disabled = restore.disabled = false; }
  }

  download.addEventListener('click', () => run((why) => 'No backup was made: ' + why, async () => {
    say('Saving...');
    const d = now();
    const saved = await invoke('backup_chats', { date: d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) });
    say('Saved ' + count(saved) + ' to ' + saved.path + '.' + (saved.tooLargeForWeb ? ' It is larger than 32 MB, so the browser version cannot restore it.' : ''));
  }));
  restore.addEventListener('click', () => { if (!working && !waiting()) input.click(); });
  input.addEventListener('change', () => {
    const file = input.files && input.files[0];
    input.value = ''; // so the same file can be chosen again
    if (!file || waiting()) return;
    return run((why) => 'Not restored: ' + why + ' Nothing was changed.', async () => {
      if (file.size > MAX_FILE_BYTES) throw new Error('The file is larger than 256 MB.');
      say('Restoring...');
      const added = await invoke('restore_chats', { text: await file.text() });
      if (!added.chats) { say('The file has no chats, so nothing was added.'); return; }
      // Loading the chats again while a reply is being made would redraw over it.
      if (busy()) { say('Added ' + count(added) + '. They show the next time you open Escanor.'); return; }
      try { await reload(); say('Added ' + count(added) + '.'); }
      catch (e) { say('Added ' + count(added) + '. Close Escanor and open it again to see them.'); log('backup reload', e); }
    });
  });
}
