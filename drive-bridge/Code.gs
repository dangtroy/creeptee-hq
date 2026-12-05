/**
 * CREEPTEE HQ – Drive bridge.
 * A tiny web app that lets creeptee-hq list the team's "Final" print files in the _Creeptee folder and download one.
 * It runs as you, so it sees exactly what you can see in Drive. Nothing is changed in Drive.
 *
 * Setup (once):
 *  1. Paste this file into a new project at script.google.com.
 *  2. Run setup() and allow access. Copy the DRIVE_BRIDGE_SECRET it prints (View → Logs / Execution log).
 *  3. Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone. Copy the web app URL.
 *  4. In Vercel add DRIVE_BRIDGE_URL (the URL) and DRIVE_BRIDGE_SECRET (the secret), Production + Preview.
 */
const ROOT_FOLDER_ID = '1O096tTewv4EPZJQ13MtJ1NRJDN_Qln_X'; // _Creeptee
const MAX_DEPTH = 3;

function setup() {
  const secret = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  PropertiesService.getScriptProperties().setProperty('SECRET', secret);
  // Touch the services once so their permissions are asked for now.
  DriveApp.getFolderById(ROOT_FOLDER_ID).getName();
  try { DocumentApp.getActiveDocument(); } catch (e) {}
  Logger.log('DRIVE_BRIDGE_SECRET=' + secret);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const secret = PropertiesService.getScriptProperties().getProperty('SECRET');
  if (!secret || p.secret !== secret) return json({ error: 'unauthorized' });
  try {
    if (p.action === 'list') return json({ files: listFinals() });
    if (p.action === 'file') return json(getFile(p.id));
    if (p.action === 'caption') return json(getCaption(p.id));
    return json({ error: 'unknown action' });
  } catch (err) {
    return json({ error: String(err && err.message || err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function listFinals() {
  const out = [];
  walk(DriveApp.getFolderById(ROOT_FOLDER_ID), [], out, 0);
  out.sort(function (a, b) { return a.modified < b.modified ? 1 : -1; });
  return out;
}

function walk(folder, path, out, depth) {
  const here = depth === 0 ? [] : path.concat(folder.getName());
  const files = folder.getFiles();
  const finals = [];
  let captionId = null;
  while (files.hasNext()) {
    const f = files.next();
    const name = f.getName();
    const mime = f.getMimeType();
    if (mime === MimeType.GOOGLE_DOCS && /^legenda/i.test(name)) captionId = f.getId();
    else if (mime === 'image/png' && /final/i.test(name)) finals.push(f);
  }
  finals.forEach(function (f) {
    out.push({
      id: f.getId(),
      name: f.getName(),
      folder: here.join(' / '),
      size: f.getSize(),
      modified: f.getLastUpdated().toISOString(),
      captionId: captionId,
      url: f.getUrl(),
    });
  });
  if (depth >= MAX_DEPTH) return;
  const subs = folder.getFolders();
  while (subs.hasNext()) walk(subs.next(), here, out, depth + 1);
}

/** Only files inside the _Creeptee folder can be read. */
function insideRoot(file) {
  let level = [file.getParents()];
  for (let d = 0; d <= MAX_DEPTH + 1; d++) {
    const next = [];
    for (let i = 0; i < level.length; i++) {
      const it = level[i];
      while (it.hasNext()) {
        const folder = it.next();
        if (folder.getId() === ROOT_FOLDER_ID) return true;
        next.push(folder.getParents());
      }
    }
    if (!next.length) return false;
    level = next;
  }
  return false;
}

function getFile(id) {
  const f = DriveApp.getFileById(id);
  if (!insideRoot(f)) return { error: 'That file is not in the _Creeptee folder.' };
  return { name: f.getName(), mimeType: f.getMimeType(), base64: Utilities.base64Encode(f.getBlob().getBytes()) };
}

function getCaption(id) {
  const f = DriveApp.getFileById(id);
  if (!insideRoot(f)) return { error: 'That file is not in the _Creeptee folder.' };
  return { text: DocumentApp.openById(id).getBody().getText().slice(0, 4000) };
}
