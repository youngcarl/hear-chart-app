import { expect, test, type Page } from '@playwright/test';

/** 跳过首次运行对话框，默认关掉语音和参考音。 */
async function openApp(page: Page, tts = false) {
  await page.addInitScript((tts) => {
    localStorage.setItem(
      'hear-chart.settings.v1',
      JSON.stringify({ tts, speed: 0.2, asked: true, refTone: false, lastChartId: null }),
    );
  }, tts);
  await page.goto('/');
}

test('显式勾选“首行是表头”会跳过任意首行', async ({ page }) => {
  await openApp(page);
  await page.fill('#mData', '周一,坏行\n9月,86\n10月,92');
  await page.check('#mHasHeader');
  await page.click('form button[type=submit]');

  await expect(page.locator('.chart')).toHaveAttribute('aria-label', '我的数据，折线图');
  await expect(page.locator('.err p')).toHaveCount(0);
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('9月');
  await expect(rows.nth(0)).toContainText('86');
  await expect(rows.nth(1)).toContainText('10月');
});

test('不勾选时 2024,x 报第 1 行错误，不生成缺行图表', async ({ page }) => {
  await openApp(page);
  await page.fill('#mData', '2024,x\n2025,20\n2026,30');
  await expect(page.locator('#mHasHeader')).not.toBeChecked();
  await page.click('form button[type=submit]');

  await expect(page.locator('.err p').first()).toContainText('第 1 行');
  await expect(page.locator('.err p').first()).toContainText('2024,x');
  await expect(page.locator('.chart')).toHaveAttribute('aria-label', '某城市月平均气温，折线图');
});

for (const activation of ['鼠标点击', '仅 click'] as const) {
  for (const phase of ['开场', '播放'] as const) {
    if (phase === '播放' && activation === '鼠标点击') continue;
    test(`导览${phase}中${activation}停止后回到空闲且不再开场`, async ({ page }) => {
      await openApp(page);
      const tour = page.locator('.tour-btn');
      const live = page.locator('[aria-live="polite"]');
      await expect(tour).toHaveText('开始体验');
      await tour.click();
      await expect(tour).toHaveText('停止体验');
      await expect(live).toHaveText('接下来请闭上眼睛，用耳朵读一张图。');
      if (phase === '播放') {
        await expect(page.locator('.blind.on')).toHaveCount(1);
      }

      if (activation === '鼠标点击') {
        await tour.click();
      } else {
        await tour.evaluate((el) => (el as HTMLButtonElement).click());
      }

      await expect(tour).toHaveText('开始体验');
      await expect(page.locator('.blind.on')).toHaveCount(0);
      await expect(live).toHaveText('体验已结束，你可以按右方向键自己试。');
      const intros = await live.evaluate((el) => new Promise<number>((resolve) => {
        let count = 0;
        const observer = new MutationObserver(() => {
          if (el.textContent?.includes('接下来请闭上眼睛')) count++;
        });
        observer.observe(el, { childList: true, subtree: true, characterData: true });
        window.setTimeout(() => {
          observer.disconnect();
          resolve(count);
        }, 3500);
      }));
      expect(intros).toBe(0);
      await expect(tour).toHaveText('开始体验');
      await expect(page.locator('.blind.on')).toHaveCount(0);
      await expect(live).toHaveText('体验已结束，你可以按右方向键自己试。');
      await expect(page.getByRole('button', { name: '停止（Esc）', exact: false })).toBeDisabled();
    });
  }
}

test('导览总结和接下来的操作提示作为一段朗读', async ({ page }) => {
  const spoken: string[] = [];
  await page.exposeFunction('recordSpeech', (text: string) => {
    if (text) spoken.push(text);
  });
  await page.addInitScript(() => {
    window.speechSynthesis.speak = (utterance) => {
      const recordSpeech = Reflect.get(window, 'recordSpeech') as (text: string) => Promise<void>;
      void recordSpeech(utterance.text).then(() => {
        utterance.dispatchEvent(new SpeechSynthesisEvent('end', { utterance }));
      });
    };
  });
  await openApp(page, true);

  const tour = page.locator('.tour-btn');
  await tour.click();
  await expect(tour).toHaveText('停止体验');
  await expect(tour).toHaveText('开始体验');

  expect(spoken).toEqual([
    '接下来请闭上眼睛，用耳朵读一张图。',
    expect.stringMatching(/^刚才听到的是.*最高点.*最低点.*现在你自己试试，按右方向键。$/),
  ]);
  await expect(page.locator('.blind.on')).toHaveCount(0);
});

test('朗读声音优先展示常用候选，收起全部音色后保留当前选择', async ({ page }) => {
  await page.addInitScript(() => {
    const voices = [
      { voiceURI: 'xiaoxiao', name: 'Microsoft Xiaoxiao Online (Natural) - Chinese (Mainland)', lang: 'zh-CN' },
      { voiceURI: 'yunxi', name: 'Microsoft Yunxi Online (Natural) - Chinese (Mainland)', lang: 'zh-CN' },
      { voiceURI: 'hsiaoyu', name: 'Microsoft HsiaoYu Online (Natural) - Chinese (Taiwanese Mandarin)', lang: 'zh-TW' },
      { voiceURI: 'huihui', name: 'Microsoft Huihui', lang: 'zh-CN', localService: true },
      { voiceURI: 'kangkang', name: 'Microsoft Kangkang', lang: 'zh-CN', localService: true },
    ];
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => voices });
  });
  await openApp(page, true);

  const select = page.getByLabel('朗读声音');
  const options = select.locator('option');
  await expect(options).toHaveText(['自动 · 晓晓（在线）', '晓晓（在线）', '云希（在线）', 'HsiaoYu（台湾普通话，在线）']);
  const expand = page.getByRole('button', { name: '显示全部音色' });
  await expand.click();
  await expect(expand).toHaveAttribute('aria-pressed', 'true');
  await expect(options).toHaveCount(6);
  await select.selectOption('huihui');
  await expand.click();
  await expect(select).toHaveValue('huihui');
  await expect(options).toHaveCount(5);
});

test('没有候选音色时仍可选择设备提供的中文声音', async ({ page }) => {
  await page.addInitScript(() => {
    const voices = [
      { voiceURI: 'mandarin', name: '设备普通话', lang: 'zh-CN', localService: true },
      { voiceURI: 'cantonese', name: '设备粤语', lang: 'yue-HK', localService: true },
    ];
    Object.defineProperty(window.speechSynthesis, 'getVoices', { value: () => voices });
  });
  await openApp(page, true);

  const select = page.getByLabel('朗读声音');
  await expect(select.locator('option')).toHaveText(['自动 · 设备普通话', '设备普通话', '设备粤语']);
  await select.selectOption('cantonese');
  await expect(select).toHaveValue('cantonese');
});

test('逐点播报读出负百分比，S 总结读出起止值和百分点', async ({ page }) => {
  await openApp(page);
  await page.fill('#mUnit', '%');
  await page.fill('#mData', '1月,50\n2月,-12.5\n3月,20');
  await page.click('form button[type=submit]');

  const chart = page.locator('.chart');
  const live = page.locator('[aria-live="polite"]');
  await chart.press('ArrowDown');
  await expect(live).toHaveText('2月，负百分之12.5，最低点');
  await chart.press('s');
  await expect(live).toContainText('变化最大的一段是从1月到2月。数值从百分之50降到负百分之12.5，下降了62.5个百分点。');
});

test('图表聚焦时重复空格阻止默认行为且不切换播放，方向键仍可长按', async ({ page }) => {
  await openApp(page);
  const chart = page.locator('.chart');
  const playback = page.getByRole('button', { name: '播放整条（空格）', exact: false });
  await chart.scrollIntoViewIfNeeded();
  await chart.focus();
  const scrollY = await page.evaluate(() => window.scrollY);
  await page.keyboard.down('Space');
  await expect(playback).toHaveCount(0);
  const pause = page.getByRole('button', { name: '暂停（空格）', exact: false });
  await expect(pause).toBeVisible();
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.waitForTimeout(300);
  await expect(pause).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  await page.keyboard.up('Space');
  const prevented = await chart.evaluate((el) => {
    const event = new KeyboardEvent('keydown', {
      key: ' ', code: 'Space', repeat: true, bubbles: true, cancelable: true,
    });
    el.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await expect(pause).toBeVisible();
  await chart.press('Escape');
  await expect(playback).toBeVisible();
  await chart.press('Home');
  const first = await page.locator('.now').textContent();
  await chart.evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'ArrowRight', repeat: true, bubbles: true, cancelable: true,
  })));
  await expect(page.locator('.now')).not.toHaveText(first!);
});

test('闭眼模式中文本框聚焦后 Esc 仍退出并回到图表', async ({ page }) => {
  await openApp(page);
  const chart = page.locator('.chart');
  const input = page.locator('#mData');
  await input.fill('周一,12\n周二,18');
  await chart.focus();
  await page.keyboard.press('b');
  await expect(page.locator('.blind.on')).toHaveCount(1);
  await input.focus();
  await expect(input).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.blind.on')).toHaveCount(0);
  await expect(chart).toBeFocused();
  await expect(input).toHaveValue('周一,12\n周二,18');
  await expect(page.locator('[aria-live="polite"]')).toHaveText('已退出闭眼模式。');
});

for (const shortcut of ['组合输入', 'Control+Escape', 'Alt+Escape', 'Meta+Escape'] as const) {
  test(`闭眼模式中文本框 ${shortcut} 不退出、不移动焦点或阻止默认行为`, async ({ page }) => {
    await openApp(page);
    const chart = page.locator('.chart');
    const input = page.locator('#mData');
    await input.fill('周一,12\n周二,18');
    await chart.focus();
    await page.keyboard.press('b');
    await expect(page.locator('.blind.on')).toHaveCount(1);
    await input.focus();
    await expect(input).toBeFocused();
    await page.evaluate(() => {
      window.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          document.body.dataset.escapePrevented = String(event.defaultPrevented);
        }
      });
    });
    if (shortcut === '组合输入') {
      await input.evaluate((el) => el.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', code: 'Escape', isComposing: true, bubbles: true, cancelable: true,
      })));
    } else {
      await page.keyboard.press(shortcut);
    }
    await expect(page.locator('body')).toHaveAttribute('data-escape-prevented', 'false');
    await expect(page.locator('.blind.on')).toHaveCount(1);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('周一,12\n周二,18');
    await page.keyboard.press('Escape');
    await expect(page.locator('.blind.on')).toHaveCount(0);
    await expect(chart).toBeFocused();
  });
}

test('未开启闭眼模式时文本框 Esc 不被应用拦截', async ({ page }) => {
  await openApp(page);
  const input = page.locator('#mData');
  await input.fill('周一,12\n周二,18');
  await expect(page.locator('.blind.on')).toHaveCount(0);
  await page.evaluate(() => {
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        document.body.dataset.escapePrevented = String(event.defaultPrevented);
      }
    });
  });
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).toHaveAttribute('data-escape-prevented', 'false');
  await expect(input).toBeFocused();
  await expect(input).toHaveValue('周一,12\n周二,18');
  await expect(page.locator('.blind.on')).toHaveCount(0);
});
