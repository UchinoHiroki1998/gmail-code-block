// 実行: node --test test/copy.test.mjs（要 playwright）
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const PAGE = new URL('./mock-received.html', import.meta.url).href;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser.close(); });

async function openPage() {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    window.__copied = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t) => { window.__copied.push(t); } },
    });
  });
  await page.goto(PAGE);
  return page;
}

test('受信メールのコードブロックのコピーボタンで、NBSP を半角スペースに戻したコードがコピーされる', async () => {
  const page = await openPage();
  await page.click('#received .gcb-copy');
  const copied = await page.evaluate(() => window.__copied);
  assert.deepEqual(copied, ['def hello\n  puts  "a  b"\nend']);
  await page.close();
});

test('コードブロックでない表にはコピーボタンを出さない', async () => {
  const page = await openPage();
  assert.equal(await page.locator('#received .gcb-copy').count(), 1);
  await page.close();
});

test('作成画面に挿入したブロックにはコピーボタンを出さない（送信するメールに混ざらない）', async () => {
  const page = await openPage();
  await page.evaluate(() => {
    const { table } = window.__gmailCodeBlock.buildBlock({
      code: 'x = 1', lang: 'python', theme: 'light', tabSize: 2, showCaption: true, caption: '',
    });
    document.getElementById('compose').append(table);
  });
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#compose .gcb-copy').count(), 0);
  await page.close();
});

test('後から表示されたメールにもコピーボタンが付き、何度スキャンしても1つだけ', async () => {
  const page = await openPage();
  await page.evaluate(() => {
    const clone = document.getElementById('received').cloneNode(true);
    clone.id = 'later';
    clone.querySelectorAll('.gcb-copy').forEach((b) => b.remove());
    document.body.append(clone);
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => document.body.append(document.createElement('div')));
  await page.waitForTimeout(100);
  assert.equal(await page.locator('#later .gcb-copy').count(), 1);
  assert.equal(await page.locator('#received .gcb-copy').count(), 1);
  await page.close();
});

test('挿入したブロックを編集で開くと、元のコードと見出しが戻る', async () => {
  const page = await openPage();
  const result = await page.evaluate(() => {
    const api = window.__gmailCodeBlock;
    const code = 'def f():\n\treturn  1';
    const { table } = api.buildBlock({ code, lang: 'python', theme: 'dark', tabSize: 4, showCaption: true, caption: 'a.py' });
    return api.extractBlock(table);
  });
  assert.deepEqual(result, {
    code: 'def f():\n    return  1', lang: 'python', theme: 'dark', caption: 'a.py', showCaption: true,
  });
  await page.close();
});
