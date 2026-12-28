#!/usr/bin/env node
/**
 * Zero-dependency headless Chrome (CDP) screenshot & QA harness.
 *
 * Usage:
 *   node scripts/qa/shoot.mjs <baseUrl> <outDir> [--mobile] [--spots "McGill,Plateau"] [--query "qa=1"] [--url-spot mcgill] [--wait 16000]
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DEFAULT_SPOTS = [
  { label: 'Mount Royal', id: 'mount-royal' },
  { label: 'Downtown', id: 'downtown' },
  { label: 'Grande Roue', id: 'la-grande-roue' },
  { label: 'Ste-Catherine', id: 'desjardins' },
  { label: 'Notre-Dame', id: 'notre-dame' },
  { label: 'McGill', id: 'mcgill' },
  { label: 'Concordia', id: 'concordia' },
  { label: 'St-Laurent', id: 'murals' },
  { label: 'Lachine Canal', id: 'lachine-canal' },
  { label: 'Old Port', id: 'old-port-science' },
  { label: 'Old Montreal', id: 'old-montreal' },
  { label: 'Plateau', id: 'plateau' },
];

function parseArgs(argv) {
  const positional = [];
  const opts = {
    mobile: false,
    landscape: false,
    spots: null,
    query: 'qa=1',
    urlSpot: null,
    waitMs: 16000,
    bootMs: 18000,
    format: 'jpeg',
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--mobile') opts.mobile = true;
    else if (a === '--landscape') { opts.mobile = true; opts.landscape = true; }
    else if (a === '--spots') opts.spots = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--query') opts.query = argv[++i] ?? '';
    else if (a === '--url-spot') opts.urlSpot = argv[++i];
    else if (a === '--wait') opts.waitMs = Number(argv[++i]) || 16000;
    else if (a === '--boot') opts.bootMs = Number(argv[++i]) || 18000;
    else if (a === '--png') opts.format = 'png';
    else positional.push(a);
  }
  return { baseUrl: positional[0] || 'http://localhost:5199', outDir: positional[1] || 'qa-shots/latest', opts };
}

function findChrome() {
  const candidates = [
    path.join(
      os.homedir(),
      'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    ),
    path.join(
      os.homedir(),
      'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    ),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error(`No Playwright headless Chromium found in: ${candidates.join(', ')}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slugify = (s) => s.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_-]/g, '');

function appendQuery(url, query) {
  if (!query) return url;
  const u = new URL(url);
  for (const [k, v] of new URLSearchParams(query)) {
    u.searchParams.set(k, v);
  }
  return u.toString();
}

const { baseUrl, outDir, opts } = parseArgs(process.argv.slice(2));
mkdirSync(outDir, { recursive: true });

const bin = findChrome();
const port = 9300 + Math.floor(Math.random() * 500);
const width = opts.landscape ? 844 : opts.mobile ? 390 : 1440;
const height = opts.landscape ? 390 : opts.mobile ? 844 : 900;
const dpr = opts.mobile ? 2 : 1;

const proc = spawn(
  bin,
  [
    `--remote-debugging-port=${port}`,
    '--use-angle=metal',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    `--window-size=${width},${height}`,
    '--hide-scrollbars',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let ws;
try {
  let targets = null;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json`);
      targets = await res.json();
      if (targets?.length) break;
    } catch {
      await sleep(200);
    }
  }
  if (!targets?.length) throw new Error('Timed out waiting for CDP target');
  const page = targets.find((t) => t.type === 'page') || targets[0];
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });

  let nextId = 0;
  const pending = new Map();
  const logs = [];

  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) rej(new Error(m.error.message || JSON.stringify(m.error)));
      else res(m.result);
    } else if (m.method === 'Runtime.consoleAPICalled') {
      const type = m.params.type;
      if (type === 'error' || type === 'warning') {
        const text = m.params.args.map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 400);
        logs.push(`[${type}] ${text}`);
      }
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      logs.push(`[exception] ${d.text} ${d.exception?.description?.slice(0, 400) ?? ''}`);
    }
  };

  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++nextId;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dpr,
    mobile: opts.mobile,
  });

  const qaReport = {
    url: baseUrl,
    mobile: opts.mobile,
    capturedAt: new Date().toISOString(),
    spots: {},
    logs: [],
  };

  const capture = async (name) => {
    const ext = opts.format === 'png' ? 'png' : 'jpg';
    const shotParams = opts.format === 'png' ? { format: 'png' } : { format: 'jpeg', quality: 80 };
    const shot = await send('Page.captureScreenshot', shotParams);
    const outPath = path.join(outDir, `${slugify(name)}.${ext}`);
    writeFileSync(outPath, Buffer.from(shot.data, 'base64'));
    const snapRes = await send('Runtime.evaluate', {
      expression: 'typeof window.__mtlQA?.snapshot === "function" ? window.__mtlQA.snapshot() : null',
      returnByValue: true,
    });
    qaReport.spots[name] = snapRes?.result?.value ?? null;
    console.log(`Captured ${outPath}`, qaReport.spots[name] ? JSON.stringify(qaReport.spots[name]) : '(no __mtlQA)');
  };

  if (opts.urlSpot) {
    const targetUrl = appendQuery(baseUrl, `${opts.query ? opts.query + '&' : ''}spot=${encodeURIComponent(opts.urlSpot)}`);
    await send('Page.navigate', { url: targetUrl });
    await sleep(Math.max(opts.bootMs, opts.waitMs));
    await capture(`url_${opts.urlSpot}`);
  } else {
    const targetUrl = appendQuery(baseUrl, opts.query);
    await send('Page.navigate', { url: targetUrl });
    await sleep(opts.bootMs);

    const spotsToShoot = opts.spots
      ? opts.spots.map((label) => {
          const found = DEFAULT_SPOTS.find(
            (s) => s.label.toLowerCase() === label.toLowerCase() || s.id.toLowerCase() === label.toLowerCase(),
          );
          return found ?? { label, id: label.toLowerCase().replace(/\s+/g, '-') };
        })
      : DEFAULT_SPOTS;

    for (const spot of spotsToShoot) {
      const clickRes = await send('Runtime.evaluate', {
        expression: `(() => {
          const label = ${JSON.stringify(spot.label)};
          const id = ${JSON.stringify(spot.id)};
          const btn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label && b.offsetParent !== null);
          if (btn) { btn.click(); return 'button'; }
          if (typeof window.__mtlQA?.teleport === 'function') { window.__mtlQA.teleport(id); return 'qa-teleport'; }
          const anyBtn = [...document.querySelectorAll('button')].find(b => b.textContent?.trim() === label);
          if (anyBtn) { anyBtn.click(); return 'hidden-button'; }
          return 'missing';
        })()`,
        returnByValue: true,
      });
      const how = clickRes?.result?.value;
      if (how === 'missing') {
        console.warn(`Could not navigate to spot "${spot.label}" (${spot.id})`);
        continue;
      }
      await sleep(opts.waitMs);
      await capture(spot.label);
    }
  }

  qaReport.logs = logs;
  writeFileSync(path.join(outDir, 'qa.json'), JSON.stringify(qaReport, null, 2));
  if (logs.length) {
    console.log('--- Console errors/warnings ---');
    console.log(logs.slice(0, 40).join('\n'));
  }
} finally {
  if (ws) ws.close();
  proc.kill('SIGKILL');
  process.exit(0);
}
