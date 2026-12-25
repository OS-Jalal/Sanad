/**
 * Walks through the built app in a real browser.
 *   npm run e2e                 the demo in dist-demo
 *   npm run e2e -- <address>    a published demo
 *   npm run e2e -- server       the real server with an empty database and a stand-in for the language model
 * PW_CHROMIUM_PATH points at a Chromium; without it the installed Chrome is used. SHOTS is a folder for screenshots.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { SAMPLES } from '../core/samples.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const target = process.argv[2] ?? 'demo';
const password = 'a long e2e password';
const stops = [];
const listen = (server) => new Promise((resolve) => { server.listen(0, '127.0.0.1', () => { stops.push(() => server.close()); resolve(server.address().port); }); });

async function startServer() {
  const model = createServer((request, response) => {
    request.resume().on('end', () => {
      const content = JSON.stringify({ statements: [{ text: 'سالی ۲۶ روز.', quotes: [{ passage: 1, quote: 'در هر سال ۲۶ روز کاری مرخصی' }] }, { text: 'این جمله ساختگی است.', quotes: [{ passage: 1, quote: 'چیزی که در متن نیست' }] }] });
      response.setHeader('Content-Type', 'application/json').end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  const probe = createServer();
  const port = await listen(probe);
  probe.close();
  const env = { ...process.env, PORT: String(port), PUBLIC_URL: `http://127.0.0.1:${port}`, DATA_DIR: mkdtempSync(join(tmpdir(), 'sanad-e2e-')), LLM_URL: `http://127.0.0.1:${await listen(model)}/v1`, LLM_MODEL: 'stand-in' };
  const user = spawn(process.execPath, ['server/user.ts', 'add', 'sara', '--admin'], { cwd: root, env, stdio: ['pipe', 'ignore', 'inherit'] });
  user.stdin.end(`${password}\n`);
  assert.equal(await new Promise((resolve) => { user.on('exit', resolve); }), 0);
  const server = spawn(process.execPath, ['server/index.ts'], { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] });
  stops.push(() => server.kill());
  await new Promise((resolve, reject) => { server.stdout.on('data', (d) => String(d).includes('ready') && resolve()); server.on('exit', () => reject(new Error('the server stopped'))); });
  return env.PUBLIC_URL;
}
async function startDemo() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  return `http://127.0.0.1:${await listen(createServer((request, response) => {
    const path = request.url === '/' ? '/index.html' : request.url;
    try { response.setHeader('Content-Type', types[extname(path)] ?? 'application/octet-stream').end(readFileSync(join(root, 'dist-demo', path))); } catch { response.writeHead(404).end(); }
  }))}`;
}

const real = target === 'server';
const url = real ? await startServer() : target === 'demo' ? await startDemo() : target;
const browser = await chromium.launch(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : { channel: 'chrome' });
stops.push(() => browser.close());

async function signIn(page, name, secret) {
  await page.getByRole('button', { name: 'ورود' }).waitFor(); // signing out takes a moment
  await page.getByLabel('نام', { exact: true }).fill(name);
  await page.getByLabel('رمز', { exact: true }).fill(secret);
  await page.getByRole('button', { name: 'ورود' }).click();
}
/** An admin closes a folder to a new reader, who then signs in and does not see what is in it. */
async function manage(page, folder, sheet, check) {
  await page.getByRole('link', { name: 'تنظیمات' }).click();
  const folders = page.getByRole('region', { name: 'پوشه‌ها' });
  const people = page.getByRole('region', { name: 'کاربران' });
  await people.getByLabel('نام کاربر تازه').fill('reza');
  await people.getByLabel('رمز کاربر تازه').fill('first password 1');
  await people.getByRole('button', { name: 'ساختن کاربر' }).click();
  await people.getByText('reza', { exact: true }).waitFor();
  await folders.getByLabel('نام پوشه‌ی تازه').fill('مالی');
  await folders.getByRole('button', { name: 'ساختن پوشه' }).click();
  await folders.getByRole('button', { name: 'ذخیره‌ی مالی' }).waitFor();
  await page.getByRole('button', { name: 'ساختن لینک تقویم' }).click();
  const link = await page.getByLabel('لینک تقویم').inputValue();
  assert.match(await (await fetch(link)).text(), /^BEGIN:VCALENDAR[\s\S]*VEVENT/);
  await page.getByRole('button', { name: 'باطل کردن لینک' }).click();
  await page.getByText('لینک باطل شد.').waitFor();
  assert.equal((await fetch(link)).status, 404);
  await check('settings');
  const wide = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 760 });
  await check('settings-phone');
  await page.setViewportSize(wide);

  await sheet('سندها');
  await folder.getByLabel('پوشه‌ی قرارداد کار نمونه').selectOption({ label: 'مالی' });
  await folder.getByText('جابه‌جا شد.').waitFor();
  await folder.getByRole('button', { name: 'مالی', exact: true }).click();
  assert.equal(await folder.getByRole('listitem').count(), 1);
  await folder.getByRole('button', { name: 'همه', exact: true }).click();
  await page.setViewportSize({ width: 360, height: 760 });
  await check('documents-phone');
  await page.setViewportSize(wide);

  await page.getByRole('button', { name: 'خروج' }).click();
  await signIn(page, 'reza', 'first password 1');
  await sheet('سندها');
  await folder.getByRole('listitem').nth(2).waitFor();
  assert.equal(await folder.getByRole('listitem').count(), 3);
  assert.equal(await folder.getByRole('button', { name: /^حذف/ }).count(), 0);
  await page.getByRole('link', { name: 'تنظیمات' }).click();
  assert.equal(await page.getByRole('region', { name: 'کاربران' }).count(), 0);
  await page.getByLabel('رمز فعلی').fill('first password 1');
  await page.getByLabel('رمز تازه', { exact: true }).fill('second password 2');
  await page.getByRole('button', { name: 'تغییر رمز' }).click();
  await page.getByText('رمز تغییر کرد.').waitFor();
  await page.getByRole('button', { name: 'خروج' }).click();

  await signIn(page, 'sara', password);
  await page.getByRole('link', { name: 'تنظیمات' }).click();
  await page.getByRole('region', { name: 'فعالیت‌ها' }).getByText('reza').first().waitFor();
  await page.getByRole('button', { name: 'خروج' }).click();
  await page.getByRole('button', { name: 'ورود' }).waitFor();
}
async function walk(name, options) {
  const page = await browser.newPage(options);
  const bad = [];
  page.on('pageerror', (e) => bad.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/401|400/.test(m.text()) && bad.push(m.text()));
  page.on('dialog', (d) => d.accept());
  const check = async (step) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: ${step} is wider than the screen`);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `sanad-${real ? 'server-' : ''}${name}-${step}.png`) });
  };
  const sheet = (label) => page.getByRole('navigation').getByRole('link', { name: label }).click();
  const folder = page.getByRole('region', { name: 'سندها' });
  const upload = (files) => page.locator('input[type=file]').setInputFiles(files);
  const contract = readFileSync(join(root, 'test/files/contract.pdf'));

  await page.goto(url);
  // enough for a phone to offer «add to home screen»
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]');
    const data = await (await fetch(link.href)).json();
    const icons = await Promise.all(data.icons.map(async (i) => (await fetch(new URL(i.src, link.href))).headers.get('content-type')));
    return { name: data.name, display: data.display, icons };
  });
  assert.deepEqual(manifest, { name: 'سند', display: 'standalone', icons: ['image/png', 'image/png', 'image/png'] });
  if (real) {
    await page.getByLabel('نام').fill('sara');
    await page.getByLabel('رمز').fill('wrong password');
    await page.getByRole('button', { name: 'ورود' }).click();
    await page.getByText('نام یا رمز درست نیست.').waitFor();
    await check('login');
    await page.getByLabel('رمز').fill(password);
    await page.getByRole('button', { name: 'ورود' }).click();
    await sheet('سندها');
    await folder.getByText('هنوز سندی نیست.').waitFor();
    await upload(SAMPLES.map((s) => ({ name: s.name, mimeType: 'text/plain', buffer: Buffer.from(s.text) })));
    await folder.getByText('۴ سند اضافه شد.').waitFor();
  }
  await sheet('سندها');
  await folder.getByRole('listitem').nth(3).waitFor();
  assert.equal(await folder.getByRole('listitem').count(), 4);
  await check('documents');
  await folder.getByLabel('جستجوی نام سند').fill('اجاره');
  assert.equal(await folder.getByRole('listitem').count(), 2);
  await folder.getByLabel('جستجوی نام سند').fill('');
  // rename and tag, then filter by the tag
  await folder.getByRole('button', { name: 'ویرایش آیین‌نامه‌ی دورکاری', exact: true }).click();
  await folder.getByLabel('نام سند', { exact: true }).fill('دورکاری ۱۴۰۵');
  await folder.getByLabel('برچسب‌ها').fill('منابع انسانی، داخلی');
  await folder.getByRole('button', { name: 'ذخیره', exact: true }).click();
  await folder.getByText('ذخیره شد.').waitFor();
  await folder.getByRole('button', { name: 'داخلی', exact: true }).click();
  assert.equal(await folder.getByRole('listitem').count(), 1);
  await folder.getByRole('button', { name: 'داخلی', exact: true }).click();
  assert.equal(await folder.getByRole('listitem').count(), 4);

  // home leads to the answer
  await sheet('خانه');
  await page.getByRole('heading', { name: 'مهلت‌های نزدیک' }).waitFor();
  await page.locator('.upcoming li').first().waitFor();
  await check('home');
  await page.getByLabel('پرسش سریع').fill('چند روز مرخصی دارم؟');
  await page.getByLabel('پرسش سریع').press('Enter');
  await page.locator('.answer').waitFor();
  assert.equal(await page.getByLabel('از سندها بپرسید').inputValue(), 'چند روز مرخصی دارم؟');

  // the theme follows the switch and is remembered
  const dark = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const before = await dark();
  await page.getByRole('button', { name: /پوسته/ }).click();
  assert.notEqual(await dark(), before);
  await page.getByRole('button', { name: /پوسته/ }).click();

  // ask, then follow a source to the underlined words
  await page.getByLabel('از سندها بپرسید').fill('چند روز مرخصی دارم؟');
  await page.getByRole('button', { name: 'بپرس' }).click();
  const answer = page.locator('.answer');
  await answer.waitFor();
  if (real) await answer.getByText('مدرکی در سندها پیدا نشد').waitFor();
  // the question is kept, and the answer can be printed
  await page.getByText('پرسش‌های پیشین').click();
  await page.getByRole('region', { name: 'پرسش‌های پیشین' }).getByRole('button', { name: 'چند روز مرخصی دارم؟' }).waitFor();
  await page.getByText('پرسش‌های پیشین').click();
  await page.evaluate(() => { window.print = () => { document.title = 'printed'; }; });
  await page.getByRole('button', { name: 'چاپ یا ذخیره‌ی PDF' }).click();
  assert.equal(await page.title(), 'printed');
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.getByRole('navigation').isVisible(), false);
  await answer.waitFor();
  await page.emulateMedia({ media: 'screen' });
  await check('ask');
  await answer.getByRole('button', { name: /ماده ۵/ }).first().click();
  const reader = page.getByRole('dialog');
  await reader.locator('u').first().waitFor();
  assert.match(await reader.locator('u').first().textContent(), /در هر سال ۲۶ روز کاری مرخصی/);
  await page.waitForTimeout(1100);
  await check('reader');
  // search inside the document and jump to a clause
  await reader.getByLabel('جستجو در این سند').fill('محرمانه');
  await reader.locator('mark').first().waitFor();
  await reader.getByRole('button', { name: 'مورد بعدی' }).click();
  await reader.locator('mark.now').waitFor();
  await reader.getByLabel('رفتن به بند').selectOption({ label: 'ماده ۷' });
  await reader.locator('.jumped', { hasText: 'پایان همکاری' }).waitFor();
  const [file] = await Promise.all([page.waitForEvent('download'), reader.getByRole('button', { name: 'دریافت فایل' }).click()]);
  assert.equal(readFileSync(await file.path(), 'utf8'), SAMPLES[0].text);
  await page.keyboard.press('Escape');
  await reader.waitFor({ state: 'detached' });

  // a PDF, a file that is not a document, and a search inside the PDF only
  await sheet('سندها');
  await upload([{ name: 'قرارداد.pdf', mimeType: 'application/pdf', buffer: contract }, { name: 'x.docx', mimeType: 'application/zip', buffer: Buffer.from('no') }]);
  await folder.getByText('فقط PDF، Word').waitFor();
  await sheet('پرسش');
  await page.getByLabel('جستجو در').selectOption({ label: 'قرارداد' });
  await page.getByLabel('از سندها بپرسید').fill('جریمه‌ی نقض محرمانگی');
  await page.getByRole('button', { name: 'بپرس' }).click();
  await page.waitForFunction(() => { const s = [...document.querySelectorAll('.hits .source span:nth-of-type(1)')]; return s.length && s.every((e) => e.textContent === 'قرارداد'); });
  assert.match(await page.locator('.hits li').first().textContent(), /ماده ۶/);
  await sheet('سندها');
  await folder.getByRole('button', { name: 'حذف قرارداد', exact: true }).click();
  await folder.getByText('سند حذف شد.').waitFor();
  await folder.getByRole('button', { name: 'حذف قرارداد', exact: true }).waitFor({ state: 'detached' });
  assert.equal(await folder.getByRole('listitem').count(), 4);

  await sheet('مهلت‌ها');
  await page.getByText('تاریخ‌های پیش رو').waitFor();
  await check('facts');
  const [calendar] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'افزودن تاریخ‌ها به تقویم' }).click()]);
  assert.match(readFileSync(await calendar.path(), 'utf8'), /^BEGIN:VCALENDAR/);
  await page.getByRole('button', { name: /^مبلغ‌ها/ }).click();
  await page.locator('.facts mark', { hasText: '۶۸ میلیون تومان' }).waitFor();

  await sheet('مقایسه');
  await page.getByText('۱ بند اضافه شده').waitFor();
  await page.locator('ins', { hasText: '۵۲' }).first().waitFor();
  await check('compare');
  await page.getByLabel('بندهای بدون تغییر را هم نشان بده').check();
  await page.locator('.row.same').first().waitFor();
  await sheet('پرسش');
  assert.equal(await page.getByLabel('از سندها بپرسید').inputValue(), 'جریمه‌ی نقض محرمانگی');
  if (real) await manage(page, folder, sheet, check);
  assert.deepEqual(bad, []);
  console.log(`${name}: OK`);
  await page.close();
}
try {
  const views = { wide: { viewport: { width: 1366, height: 860 } } };
  if (!real) Object.assign(views, { dark: { viewport: { width: 1280, height: 860 }, colorScheme: 'dark' }, tablet: { viewport: { width: 820, height: 1180 } }, phone: { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true }, small: { viewport: { width: 320, height: 640 } } });
  for (const [name, options] of Object.entries(views)) await walk(name, options);
} finally {
  for (const stop of stops.reverse()) await stop();
}
