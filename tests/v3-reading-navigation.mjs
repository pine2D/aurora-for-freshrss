import { BASE } from './v3-test-helpers.mjs';

const active = '#stream .flux.current.active > article.flux_content';
const positions = 'aurora_v3_positions:';
const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))));

async function openFirst(page, query = '') {
  await page.goto(`${BASE}/i/?state=3${query}`, { waitUntil: 'networkidle' });
  await waitForStream(page);
  await page.locator('#stream .flux .flux_header').first().click();
  await page.locator(active).waitFor();
  await settle(page);
}

// FreshRSS 1.31 retries init_normal when its script runs before #stream
// exists. A completed navigation alone does not guarantee a working row.
export async function waitForStream(page) {
  await page.waitForFunction(() => typeof document.getElementById('stream')?.onmouseup === 'function');
}

async function section(page) {
  return page.locator(active).evaluate(a => {
    const line = a.querySelector('.aurora-reading-progress');
    const rect = a.getBoundingClientRect();
    const heading = a.querySelector('.text h2:nth-of-type(3)');
    return {
      id: a.parentElement.dataset.entry,
      top: a.scrollTop,
      section: heading && heading.getBoundingClientRect().top - rect.top,
      bar: line && !line.hidden ? line.getBoundingClientRect().width / a.clientWidth : null,
      ratio: a.scrollTop / Math.max(1, a.scrollHeight - a.clientHeight),
      toc: !!a.querySelector('.aurora-toc-toggle'),
    };
  });
}

async function resizeHeight(page, height) {
  await page.setViewportSize({ width: 1024, height });
  await settle(page);
}

async function checkRestoredEnd(page, check, engine) {
  const art = page.locator(active);
  const key = async name => { await page.keyboard.press(name); await settle(page); };
  // Increase the height while the other article is open. Scrolling after
  // restoration would mark the position dirty and hide a missed cleanup.
  for (const mode of ['block', 'pixel fallback']) {
    await resizeHeight(page, 690);
    await art.evaluate(a => { a.scrollTop = a.scrollHeight - a.clientHeight - 90; });
    await settle(page);
    const near = await section(page);
    await key('j');
    if (mode === 'pixel fallback') {
      await page.evaluate(([prefix, id]) => {
        const key = prefix + location.pathname;
        const list = JSON.parse(sessionStorage.getItem(key));
        delete list.find(item => item.entry === id).path;
        sessionStorage.setItem(key, JSON.stringify(list));
      }, [positions, near.id]);
    }
    await resizeHeight(page, 900);
    await key('k');
    const clamped = await section(page);
    await key('j');
    await key('k');
    const restart = await section(page);
    check(`${engine}: restoring the ${mode} at the end in a taller window clears the position on exit`,
      near.ratio > 0.8 && near.ratio < 1 && clamped.ratio > 0.999 &&
      clamped.id === near.id && restart.id === near.id && restart.top === 0,
      JSON.stringify({ near, clamped, restart }));
  }
}

// A temporary split can leave a perfectly valid path to a different P
// once FreshRSS renders the original article on a new page.
async function checkShiftedParagraph(page, check, engine) {
  const row = page.locator('#stream .flux[data-link$="/articles/019"]');
  const art = page.locator(active);
  const key = async name => { await page.keyboard.press(name); await settle(page); };
  const open = async () => {
    await waitForStream(page);
    const article = row.locator('article.flux_content');
    if (!await article.isVisible()) await row.locator('.flux_header').click();
    await article.waitFor();
    await settle(page);
  };
  const read = () => art.evaluate(a => {
    const r = a.getBoundingClientRect();
    const line = document.elementFromPoint(r.left + r.width / 2, r.top + 40);
    return {
      id: a.parentElement.dataset.entry, top: a.scrollTop, height: a.scrollHeight,
      phase: line?.closest('p')?.textContent.slice(0, 3),
      paragraphs: a.querySelectorAll('.text > p').length,
    };
  });
  const saved = async () => page.evaluate(([prefix, id]) => {
    const records = JSON.parse(sessionStorage.getItem(prefix + location.pathname) || '[]');
    return records.find(item => item.entry === id);
  }, [positions, await row.getAttribute('data-entry')]);
  const scroll = async top => {
    await art.evaluate((a, y) => { a.scrollTop = y; }, top);
    await settle(page);
  };

  const fullList = async () => {
    await page.goto(`${BASE}/i/?state=3`, { waitUntil: 'networkidle' });
    await open();
  };
  await fullList();
  const cases = [
    ['reload', 3160, 'first visit'],
    ['switch', 3050, 'restored'],
    ['reload', 3160, 'restored'],
    ['reload', 3070, 'scroll before split'],
    ['reload', 3160, 'scroll after split'],
    ['reload', 3140, 'scroll after switch'],
    ['search', 3270, 'restored'],
    ['search', 3160, 'scroll after split'],
  ];
  for (const [route, start, timing] of cases) {
    await scroll(start);
    if (timing !== 'first visit') await key('j');
    const prior = await saved();
    if (timing !== 'first visit') await key('k');
    const restored = await read();
    const top = timing.startsWith('scroll') ? start + 120 : start;
    if (timing === 'scroll before split') await scroll(top);
    const before = await read();
    await art.evaluate(a => {
      const first = a.querySelector('.text > p:nth-of-type(2)');
      const extra = first.cloneNode(false);
      const lines = first.innerHTML.split('<br>');
      first.innerHTML = lines.slice(0, 50).join('<br>');
      extra.innerHTML = lines.slice(50).join('<br>');
      first.style.marginBottom = extra.style.marginTop = '0';
      first.after(extra);
    });
    await settle(page);
    if (timing === 'scroll after switch') {
      // Reopening the same altered article must not make its path trusted.
      await key('j');
      await key('k');
    }
    if (timing.startsWith('scroll after')) await scroll(top);
    const split = await read();
    if (route === 'switch') {
      await key('j');
      await key('k');
    } else if (route === 'reload') {
      // Exercise pagehide in the live document. Firefox's automation-level
      // reload can expose the previous session record in the new document.
      await Promise.all([page.waitForEvent('load'), page.evaluate(() => location.reload())]);
      await open();
    } else {
      await openFirst(page, '&search=' + encodeURIComponent('长列表增量'));
    }
    const result = await read();
    const record = await saved();
    check(`${engine}: splitting an earlier paragraph preserves the reading line on ${route} (${timing})`,
      (timing === 'first visit' ? !prior : prior?.tag === 'P' && prior.top === start) &&
      restored.top === start && before.top === (timing === 'scroll before split' ? top : start) &&
      before.paragraphs === 4 && split.paragraphs === 5 && split.top === top && result.top === top &&
      result.paragraphs === (route === 'switch' ? 5 : 4) &&
      [restored, before, split, result].every(s => s.id === before.id && s.phase === '加载中' &&
        s.height === before.height) &&
      record?.top === top && Object.keys(record).length === 2,
      JSON.stringify({ prior, restored, before, split, result, record }));
    if (route === 'switch') {
      await page.reload({ waitUntil: 'networkidle' });
      await open();
      const fresh = await read();
      check(`${engine}: the saved reading line also survives reloading the unsplit article after a switch`,
        fresh.id === before.id && fresh.paragraphs === 4 && fresh.phase === '加载中' && fresh.top === top,
        JSON.stringify(fresh));
    } else if (route === 'search') {
      // The search only has one result. Return to the full list for j/k.
      await fullList();
    }
  }

  // A new paragraph below the reading line leaves the block address valid.
  await scroll(3400);
  const stable = await read();
  await art.evaluate(a => {
    const extra = document.createElement('p');
    extra.textContent = 'Additional text at the end';
    a.querySelector('.text').append(extra);
  });
  await settle(page);
  await key('j');
  const record = await saved();
  await key('k');
  const longer = await read();
  check(`${engine}: appending a paragraph retains the original block and fraction`,
    stable.paragraphs === 4 && longer.paragraphs === 5 && longer.height > stable.height &&
    stable.id === longer.id && longer.top === 3400 && longer.phase === '加载中' &&
    record?.tag === 'P' && record.path.at(-1) === 2 && Number.isFinite(record.fraction),
    JSON.stringify({ stable, longer, record }));

  // A non-reading sibling changes the saved children path without moving
  // any paragraph in a flat list of blocks or changing the height.
  // A delayed extension can finish this edit while another row is open.
  await key('j');
  await row.locator('article.flux_content').evaluate(a => {
    const insert = document.createElement('div');
    insert.hidden = true;
    a.querySelector('.text').prepend(insert);
  });
  const whileAway = await saved();
  await key('k');
  const returned = await read();
  check(`${engine}: a hidden sibling added while the article is closed cannot displace the restored paragraph`,
    whileAway?.tag === 'P' && returned.id === longer.id && returned.phase === longer.phase && returned.top === longer.top,
    JSON.stringify({ whileAway, longer, returned }));
  await scroll(3510);
  const shifted = await read();
  await key('j');
  const moved = await saved();
  await page.reload({ waitUntil: 'networkidle' });
  await open();
  const fresh = await read();
  check(`${engine}: a non-paragraph insertion before the reading line cannot change the paragraph on reload`,
    shifted.height === longer.height && shifted.phase === '加载中' && moved?.top === 3510 &&
    Object.keys(moved).length === 2 && fresh.top === shifted.top && fresh.phase === shifted.phase,
    JSON.stringify({ shifted, moved, fresh }));
}

async function checkArticleChanges(page, check, engine) {
  const art = page.locator(active);
  const focus = art.locator('.aurora-focus-toggle');
  const switchBack = async height => {
    await page.keyboard.press('j');
    await settle(page);
    const other = await section(page);
    if (height) await resizeHeight(page, height);
    await page.keyboard.press('k');
    await settle(page);
    return other.id;
  };
  // Place the reading line in the space between the table and heading.
  await art.evaluate(a => {
    const heading = a.querySelector('.text h2:nth-of-type(3)');
    a.scrollTop += heading.getBoundingClientRect().top - a.getBoundingClientRect().top - 57;
  });
  await settle(page);
  const start = await section(page);
  await focus.click();
  await settle(page);
  const middle = await section(page);
  await focus.click();
  await settle(page);
  const back = await section(page);
  check(`${engine}: a gap before a heading keeps the same section in view both ways through focus`,
    Math.abs(start.section - 57) < 2 && Math.abs(middle.section - start.section) < 3 &&
    Math.abs(back.section - start.section) < 3, JSON.stringify({ start, middle, back }));

  const toc = art.locator('.aurora-toc-toggle');
  // Resizing the text without changing any headings must not dismiss a
  // menu with more sections than the closed-state threshold.
  await toc.press('Enter');
  await art.locator('#aurora-toc button:focus').waitFor();
  const grew = await art.locator('.text').first().evaluate(text => {
    const height = text.offsetHeight;
    const p = document.createElement('p');
    p.textContent = 'A new paragraph below the last section.';
    text.append(p);
    return text.offsetHeight > height;
  });
  await settle(page);
  check(`${engine}: text reflow preserves the open four-section outline and keyboard focus`,
    grew && await art.locator('#aurora-toc button:visible').count() === 4 &&
    await art.locator('#aurora-toc button:focus').count() === 1);
  await page.keyboard.press('Escape');

  // A translation can change the outline while a section button has focus.
  const dropHeading = async () => {
    await toc.press('Enter');
    await art.locator('#aurora-toc button:focus').waitFor();
    await art.locator('.text h2').first().evaluate(el => el.remove());
    await settle(page);
  };
  await dropHeading();
  const refocused = await toc.evaluate(el => document.activeElement === el);
  await dropHeading();
  check(`${engine}: a changed outline returns focus to Contents or the article when the control disappears`,
    refocused && !await toc.count() && await art.evaluate(a => document.activeElement === a));

  // Focus fits the article on one screen. Returning to the narrower
  // layout should still show the line that led into focus.
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    text.replaceChildren();
    for (let i = 0; i < 8; i++) {
      const p = document.createElement('p');
      p.textContent = 'Example line in the article should be long enough to require wrapping. '.repeat(2);
      text.append(p);
    }
  });
  await settle(page);
  await art.evaluate(a => { a.scrollTop = 135; });
  await settle(page);
  const narrow = await section(page);
  await focus.click();
  await settle(page);
  const focusFits = await art.evaluate(a => a.scrollHeight <= a.clientHeight + 1);
  await focus.click();
  await settle(page);
  const original = await section(page);
  check(`${engine}: a temporary single-screen focus layout preserves the previous reading offset`,
    narrow.top === 135 && narrow.ratio < 1 && focusFits && original.top === narrow.top, JSON.stringify({ narrow, focusFits, original }));

  // Subpixel rounding can leave a single scrollable pixel in Focus.
  const pixel = await art.evaluateHandle(a => {
    const edge = document.createElement('i');
    edge.style.cssText = 'position:absolute;top:100%;width:1px;height:1px';
    a.append(edge);
    return edge;
  });
  await focus.click();
  await settle(page);
  const one = await art.evaluate(a => {
    a.scrollTop = a.scrollHeight;
    return [a.scrollHeight - a.clientHeight, a.scrollTop];
  });
  await focus.click();
  await settle(page);
  const returnedTop = await art.evaluate(a => a.scrollTop);
  await pixel.evaluate(el => el.remove());
  await switchBack();
  const reopened = await art.evaluate(a => a.scrollTop);
  check(`${engine}: one pixel of overflow in Focus cannot turn a partial read into the end`,
    one[0] === 1 && one[1] === 1 && returnedTop === 135 && reopened === 135, JSON.stringify({ one, returnedTop, reopened }));

  // An extension can replace .text first and fill its new node later.
  await art.evaluate(a => {
    a.scrollTop = 0;
    const old = a.querySelector('.text');
    old.replaceWith(old.cloneNode(false));
  });
  await settle(page);
  const empty = await section(page);
  await art.evaluate(a => { a.querySelector('.text').innerHTML = '<p>Loading…</p>'; });
  await settle(page);
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    text.innerHTML = '<h2>One</h2><p>First</p><h2>Two</h2><p>Second</p><h2>Three</h2>';
    for (const p of text.querySelectorAll('p')) p.style.height = '1500px';
  });
  await settle(page);
  await art.evaluate(a => { a.scrollTop = 950; });
  await settle(page);
  const filled = await section(page);
  const saved = () => page.evaluate(([prefix, id]) => {
    const list = JSON.parse(sessionStorage.getItem(prefix + location.pathname) || '[]');
    return list.find(item => item.entry === id);
  }, [positions, filled.id]);
  const other = await switchBack();
  const filledBlock = await saved();
  const restored = await section(page);
  check(`${engine}: replaced and later expanded article text updates Contents, progress and resume`,
    !empty.toc && empty.bar === null && filled.toc && filled.bar > 0 && Math.abs(filled.bar - filled.ratio) < 0.002 &&
    filledBlock?.tag === 'P' && other !== filled.id && restored.id === filled.id && Math.abs(restored.top - 950) < 2,
    JSON.stringify({ empty, filled, filledBlock, restored }));

  await art.evaluate(a => { a.scrollTop = 1050; });
  await settle(page);
  const before = await section(page);
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    const replacement = text.cloneNode(true);
    replacement.querySelector('p').textContent = 'Translated';
    text.replaceWith(replacement);
  });
  await settle(page);
  const replaced = await section(page);
  const away = await switchBack();
  const resumed = await section(page);
  check(`${engine}: replacing the text at the same height after scrolling preserves the new position`,
    before.top === 1050 && before.ratio === replaced.ratio && before.top === replaced.top &&
    away !== before.id && resumed.id === before.id && Math.abs(resumed.top - before.top) < 2,
    JSON.stringify({ before, replaced, resumed }));

  // Reopen without scrolling. The old path must change even when the new
  // article is the same height and both paths would restore the same pixels.
  const oldBlock = await saved();
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    const replacement = text.cloneNode(true);
    const paragraph = replacement.querySelector('p');
    const wrapper = document.createElement('div');
    wrapper.style.display = 'contents';
    paragraph.replaceWith(wrapper);
    wrapper.append(paragraph);
    text.replaceWith(replacement);
  });
  await settle(page);
  await switchBack();
  const newBlock = await saved();
  const rewrapped = await section(page);
  check(`${engine}: replacing a restored article with a different structure records its new paragraph path`,
    newBlock?.tag === 'P' && newBlock.path.length === oldBlock.path.length + 1 &&
    rewrapped.top === resumed.top && rewrapped.ratio === resumed.ratio,
    JSON.stringify({ oldBlock, newBlock, resumed, rewrapped }));

  // Keep .text and its dimensions intact, so no observer or scroll can
  // resample the paragraph before the reader switches away.
  for (const mode of ['restored', 'scrolled']) {
    if (mode === 'scrolled') {
      await art.evaluate(a => { a.scrollTop = 1150; });
      await settle(page);
    }
    const start = await section(page);
    await art.evaluate((a, mode) => {
      const paragraph = a.querySelector('.text p');
      const translated = paragraph.cloneNode(true);
      translated.textContent = 'New translation';
      paragraph.replaceWith(translated);
      if (mode === 'restored') {
        // The old path still points to a P, but its fraction is now wrong.
        const tail = translated.cloneNode(true);
        translated.style.height = '1250px';
        translated.style.marginBottom = '0';
        tail.style.height = '250px';
        translated.after(tail);
      }
    }, mode);
    await settle(page);
    const changed = await section(page);
    const other = await switchBack();
    const record = await saved();
    const result = await section(page);
    check(`${engine}: swapping a ${mode} paragraph in place preserves only the pixel position`,
      start.top === (mode === 'scrolled' ? 1150 : 1050) && start.top === changed.top &&
      start.ratio === changed.ratio && other !== start.id && result.id === start.id &&
      record?.top === start.top && Object.keys(record).length === 2 && result.top === start.top,
      JSON.stringify({ start, changed, record, result }));
  }

  // Collapse content below the restored paragraph so the end moves up to
  // the exact same offset. If it grows again, the article is unfinished.
  const limit = await art.evaluate(a => {
    const old = a.querySelector('.text');
    const text = old.cloneNode(false);
    old.replaceWith(text);
    text.innerHTML = '<p>Start</p><details><summary>More</summary><p>Inside</p></details><p>End</p>';
    text.firstElementChild.style.height = '2400px';
    text.querySelector('details p').style.height = '600px';
    text.lastElementChild.style.height = '200px';
    const max = a.scrollHeight - a.clientHeight;
    text.querySelector('details').open = true;
    return max;
  });
  await settle(page);
  await art.evaluate((a, y) => { a.scrollTop = y; }, limit);
  await settle(page);
  await switchBack();
  const details = art.locator('.text details');
  const flip = async () => { await details.locator('summary').click(); await settle(page); };
  const open = await section(page);
  const restoredBlock = await saved();
  await flip();
  const closed = await section(page);
  await flip();
  await switchBack();
  const unfinished = await section(page);
  check(`${engine}: a temporary end during restoration does not discard the position after content grows`,
    restoredBlock?.tag === 'P' && open.top === limit && open.ratio < 1 && closed.top === limit && closed.ratio === 1 &&
    unfinished.top === limit && unfinished.ratio < 1, JSON.stringify({ restoredBlock, limit, open, closed, unfinished }));
  await flip();
  const end = await section(page);
  await switchBack();
  const restart = await section(page);
  check(`${engine}: collapsing to the restored offset clears the finished article without a scroll event`,
    end.top === limit && end.ratio === 1 && restart.id === end.id && restart.top === 0,
    JSON.stringify({ limit, end, restart }));

  // If the whole article fits, a stale position is only visible when we
  // return to the smaller window. Try both temporary and final resizes.
  await art.evaluate(a => {
    const old = a.querySelector('.text');
    const text = old.cloneNode(false);
    old.replaceWith(text);
    text.innerHTML = '<p>First</p><p>Last</p>';
    text.firstElementChild.style.height = '620px';
  });
  await resizeHeight(page, 520);
  await art.evaluate(a => { a.scrollTop = 250; });
  await settle(page);
  await switchBack(1240);
  const fits = await art.evaluate(a => a.scrollHeight === a.clientHeight);
  const fitBlock = await saved();
  await resizeHeight(page, 520);
  const temporary = await section(page);
  await switchBack(1240);
  await switchBack(520);
  const cleared = await section(page);
  check(`${engine}: a one-screen restore clears only if the article still fits on exit`,
    fitBlock?.tag === 'P' && fits && Math.abs(temporary.top - 250) < 2 && cleared.id === temporary.id && cleared.top === 0,
    JSON.stringify({ fitBlock, fits, temporary, cleared }));
  await art.evaluate(a => { a.scrollTop = 250; });
  await settle(page);
  await switchBack(1240);
  const replacedBlock = await saved();
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    text.replaceWith(text.cloneNode(true));
  });
  await settle(page);
  const stillFits = await art.evaluate(a => a.scrollHeight === a.clientHeight);
  await switchBack(520);
  const afterReplacement = await section(page);
  check(`${engine}: replacing the restored block at the same height still clears a finished article`,
    replacedBlock?.tag === 'P' && stillFits && afterReplacement.id === cleared.id && afterReplacement.top === 0,
    JSON.stringify({ replacedBlock, stillFits, afterReplacement }));
  await resizeHeight(page, 900);

  // Emulate disabling the dates in the header and list without editing user settings.
  await art.evaluate(a => {
    a.scrollTop = 0;
    a.querySelector('.content > header .subtitle .date').remove();
    a.parentElement.querySelector('.flux_header .date').remove();
  });
  await settle(page);
  await switchBack();
  const date = await art.locator(':scope > footer .date time').evaluate(el => ({
    width: el.offsetWidth, fits: el.closest('ul').scrollWidth <= el.closest('ul').clientWidth + 1,
  }));
  check(`${engine}: a compact toolbar retains the only publication date`, date.width > 0 && date.fits, JSON.stringify(date));
}

async function checkReadingTransitions(page, check, engine) {
  const art = page.locator(active);
  const footer = art.locator(':scope > footer');
  const size = async width => {
    await page.setViewportSize({ width, height: 900 });
    await settle(page);
  };
  const key = async name => { await page.keyboard.press(name); await settle(page); };
  const hits = controls => controls.evaluateAll(nodes => nodes.filter(el => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
  }).length);

  await size(375);
  await openFirst(page);
  await size(1024);
  const contents = art.locator('.aurora-toc-toggle');
  await contents.press('Enter');
  await art.locator('#aurora-toc button').nth(1).press('Enter');
  const jumped = await art.evaluate(a => document.activeElement === a);
  await contents.press('Enter');
  await art.locator('#aurora-toc button:focus').waitFor();
  await art.evaluate(a => a.querySelectorAll('.text h2').forEach(h => h.remove()));
  await settle(page);
  check(`${engine}: a story opened on a phone accepts keyboard focus after widening, jumping or losing Contents`,
    jumped && !await contents.count() && await art.evaluate(a => document.activeElement === a), JSON.stringify({ jumped }));

  const bookmark = art.locator('footer .manage > .bookmark');
  const shareName = art.locator('footer .share .dropdown-toggle');
  await bookmark.evaluate(el => {
    el.title = 'New title';
    el.setAttribute('aria-label', 'New label');
  });
  await shareName.evaluate(el => { el.title = 'Send a copy'; });
  await footer.locator('.aurora-focus-toggle').click();
  await settle(page);
  const names = el => [el.title, el.getAttribute('aria-label')];
  const labels = [await bookmark.evaluate(names), await shareName.evaluate(names)];
  check(`${engine}: refreshing the toolbar respects changed titles and independently set accessible labels`,
    labels[0][0] === 'New title' && labels[0][1] === 'New label' &&
    labels[1][0] === 'Send a copy' && labels[1][1] === 'Send a copy', JSON.stringify(labels));
  await size(840);
  const cleanTitles = [await bookmark.evaluate(names), await shareName.evaluate(names)];
  check(`${engine}: teardown removes only the label generated from the updated title`,
    cleanTitles[0][0] === 'New title' && cleanTitles[0][1] === 'New label' &&
    cleanTitles[1][0] === 'Send a copy' && cleanTitles[1][1] === null, JSON.stringify(cleanTitles));

  await size(1024);
  await checkShiftedParagraph(page, check, engine);
  await openFirst(page);
  await checkRestoredEnd(page, check, engine);
  const share = footer.locator('.share .dropdown-toggle');
  const menu = footer.locator('.share .dropdown-menu');
  const toc = footer.locator('.aurora-toc-toggle');
  await share.press('Enter');
  await menu.waitFor();
  const length = await page.evaluate(() => history.length);
  for (let i = 0; i < 16 && !await toc.evaluate(el => el === document.activeElement); i++) {
    await page.keyboard.press('Tab');
  }
  const reached = await toc.evaluate(el => el === document.activeElement);
  if (reached) await key('Enter');
  const buttons = await hits(footer.locator('#aurora-toc button'));
  check(`${engine}: tabbing from Share to Contents leaves all four section buttons clickable without adding history`,
    reached && buttons === 4 && await menu.isHidden() && await page.evaluate(() => history.length) === length,
    JSON.stringify({ reached, buttons }));
  await key('Escape');
  if (await menu.isVisible()) await key('Escape');
  await toc.press('Enter');
  await share.evaluate(el => el.click());
  await menu.waitFor();
  await settle(page);
  check(`${engine}: a native dropdown opened without moving focus also dismisses Contents`,
    await footer.locator('#aurora-toc').isHidden() && await toc.getAttribute('aria-expanded') === 'false');
  await key('Escape');
  if (await menu.isVisible()) await key('Escape');

  await checkArticleChanges(page, check, engine);
  await page.locator('#stream .flux .flux_header').nth(5).click();
  await page.setViewportSize({ width: 1024, height: 420 });
  await settle(page);
  await footer.locator('.tags .dropdown-toggle').click();
  const tags = footer.locator('.tags .dropdown-menu');
  await tags.waitFor();
  await settle(page);
  const short = await tags.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const a = el.closest('article').getBoundingClientRect();
    const items = el.querySelectorAll('a');
    const hit = link => {
      const r = link.getBoundingClientRect();
      return link.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    };
    el.scrollTop = 0;
    const first = hit(items[0]);
    el.scrollTop = el.scrollHeight;
    return { first, last: hit(items[items.length - 1]), count: items.length,
      scrolled: el.scrollTop, gap: rect.top - a.top };
  });
  check(`${engine}: short desktop menu scrolls from the first to the last tag within the article`,
    short.first && short.last && short.gap >= 0 && short.count === 13 && short.scrolled > 0, JSON.stringify(short));
  await size(375);
  const small = await hits(tags.locator('a'));
  const reset = await tags.evaluate(el => !el.style.maxWidth && !el.style.maxHeight);
  await key('Escape');
  await footer.locator('.tags .dropdown-toggle').click();
  await tags.waitFor();
  await size(740);
  const wide = await tags.evaluate(el => {
    const rect = el.getBoundingClientRect();
    return { left: rect.left, right: document.documentElement.clientWidth - rect.right, max: el.style.maxWidth };
  });
  check(`${engine}: open desktop tag menu follows the mobile viewport across 840px and on reopening`,
    reset && small === 13 && wide.left === 10 && wide.right === 10 && !wide.max && await hits(tags.locator('a')) === 13,
    JSON.stringify({ small, wide }));
  await key('Escape');

  await size(1024);
  await openFirst(page, '&search=' + encodeURIComponent('精读样文'));
  await key('j');
  await art.evaluate(async a => {
    await Promise.all([...a.querySelectorAll('.text figure img')].map(img => img.decode()));
    a.scrollTop = (a.scrollHeight - a.clientHeight) * 0.7;
  });
  await settle(page);
  await footer.locator('.aurora-focus-toggle').click();
  await settle(page);
  const mid = await section(page);
  await key('k');
  const previous = await section(page);
  await key('j');
  const resumed = await section(page);
  check(`${engine}: entering focus and switching articles preserves the map reading position`,
    mid.ratio > 0.3 && mid.ratio < 0.95 && previous.id !== mid.id && resumed.id === mid.id &&
    Math.abs(resumed.top - mid.top) < 3, JSON.stringify({ mid, previous, resumed }));
  await art.evaluate(a => { a.scrollTop = a.scrollHeight; });
  await settle(page);
  await key('Escape');
  const end = await section(page);
  await key('k');
  await key('j');
  const restart = await section(page);
  check(`${engine}: exiting focus at the end clears the saved position after the layout shrinks`,
    end.ratio > 0.999 && restart.id === mid.id && restart.top === 0, JSON.stringify({ end, restart }));
  await size(1440);
}

export async function checkReadingNavigation(page, check, engine) {
  await checkReadingTransitions(page, check, engine);
  const art = page.locator(active);
  const toggle = art.locator('.aurora-toc-toggle');
  const panel = art.locator('#aurora-toc');
  const focus = art.locator('.aurora-focus-toggle');
  const key = async name => { await page.keyboard.press(name); await settle(page); };
  await openFirst(page);
  await art.evaluate(a => { a.scrollTop = 0; });
  await settle(page);
  const initial = await section(page);
  const original = await art.evaluate(a => [location.href, history.length, ...[...a.querySelectorAll('.text h2')].map(h => h.id)]);
  await toggle.press('Space');
  await panel.waitFor();
  const entries = await panel.locator('button').count();
  await key('Home');
  await key('ArrowDown');
  await key('ArrowDown');
  await key('Enter');
  const jumped = await section(page);
  const after = await art.evaluate(a => [location.href, history.length, ...[...a.querySelectorAll('.text h2')].map(h => h.id)]);
  check(`${engine}: real heading buttons jump in place without rewriting IDs, hash or history`,
    entries === 4 && initial.bar === 0 && Math.abs(jumped.section - 20) <= 2 && await panel.isHidden() &&
    JSON.stringify(original) === JSON.stringify(after) && jumped.bar > 0 && Math.abs(jumped.bar - jumped.ratio) < 0.002,
    JSON.stringify({ entries, initial, jumped, original, after }));

  // Use the last real heading as a probe. A closed menu needs only three
  // usable headings, but opening it must still offer the whole article.
  const scan = await art.evaluate(a => {
    const last = a.querySelectorAll('.text h2')[3];
    const expected = last.innerText.trim();
    const innerText = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'innerText').get;
    let reads = 0;
    Object.defineProperty(last, 'innerText', {
      configurable: true,
      get() { reads++; return innerText.call(this); },
    });
    try {
      a.parentElement.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
      const closed = reads;
      const button = a.querySelector('.aurora-toc-toggle');
      button.click();
      const tail = a.querySelector('#aurora-toc button:last-child');
      const complete = tail?.textContent === expected;
      button.click();
      return { closed, opened: reads - closed, complete };
    } finally {
      delete last.innerText;
    }
  });
  check(`${engine}: the outline reads the final heading only once and only on opening`,
    scan.closed === 0 && scan.opened === 1 && scan.complete, JSON.stringify(scan));

  await focus.click();
  await settle(page);
  await toggle.click();
  const current = await panel.locator('button').nth(2).getAttribute('aria-current');
  await key('Escape');
  const returned = await toggle.evaluate(b => b === document.activeElement && b.getAttribute('aria-expanded') === 'false');
  const inFocus = await section(page);
  check(`${engine}: focused contents mark the current section and Escape returns to the toggle before exiting focus`,
    current === 'location' && returned && await focus.getAttribute('aria-pressed') === 'true' &&
    inFocus.bar > 0 && Math.abs(inFocus.bar - inFocus.ratio) < 0.002, JSON.stringify({ current, returned, inFocus }));
  await key('Escape');
  await key('j');
  const short = await section(page);
  await key('k');
  const back = await section(page);
  check(`${engine}: short articles omit navigation and j/k resumes the previous article at its heading`,
    short.id !== initial.id && short.bar === null && !short.toc && back.id === initial.id &&
    Math.abs(back.section - jumped.section) < 3, JSON.stringify({ short, back }));

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.reload({ waitUntil: 'networkidle' });
  await waitForStream(page);
  if (!await art.count()) await page.locator('#stream .flux .flux_header').first().click();
  await art.waitFor();
  await settle(page);
  const reload = await section(page);
  await art.evaluate(a => a.parentElement.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true })));
  const repeated = await section(page);
  check(`${engine}: re-opening at a different width restores the same heading and repeated open events keep it there`,
    Math.abs(reload.section - jumped.section) < 3 && Math.abs(repeated.section - reload.section) <= 1 &&
    await toggle.count() === 1, JSON.stringify({ reload, repeated }));

  // Disable the browser's own scroll anchoring so it cannot mask a missed
  // late-media correction, then verify that a deliberate scroll takes over.
  await art.evaluate(async a => {
    a.style.overflowAnchor = 'none';
    const img = document.createElement('img');
    img.id = 'late-picture';
    a.querySelector('.text > p').appendChild(img);
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="380" height="220"/>');
    await img.decode();
  });
  await settle(page);
  const late = await section(page);
  await art.evaluate(a => { a.scrollTop = 130; });
  await settle(page);
  await art.evaluate(a => a.querySelector('#late-picture').remove());
  await settle(page);
  const manual = await section(page);
  check(`${engine}: late media above a restored paragraph keeps it in view until manual scrolling`,
    late.top > reload.top + 120 && Math.abs(late.section - reload.section) < 3 && Math.abs(manual.top - 130) < 2,
    JSON.stringify({ late, manual }));
  await art.evaluate(a => { a.style.overflowAnchor = ''; a.scrollTop = a.scrollHeight; });
  await settle(page);
  const end = await section(page);
  await key('j');
  await key('k');
  const restart = await section(page);
  check(`${engine}: full progress clears the saved location so completed articles reopen at the top`,
    Math.abs(end.bar - 1) < 0.002 && restart.top === 0 && restart.bar === 0, JSON.stringify({ end, restart }));

  // Keep native scroll anchoring enabled. A late picture can move scrollTop
  // beyond the old end before the next ResizeObserver delivery.
  await art.evaluate(a => { a.scrollTop = a.scrollHeight - a.clientHeight - 180; });
  await settle(page);
  await art.evaluate(async a => {
    const img = new Image();
    img.id = 'anchored-picture';
    img.src = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="520"/>');
    await img.decode();
    a.querySelector('.text > p').appendChild(img);
  });
  await settle(page);
  const grown = await section(page);
  await key('j');
  await key('k');
  const saved = await section(page);
  check(`${engine}: late media with native scroll anchoring retains an unfinished reading position`,
    grown.top > 0 && grown.ratio < 1 && Math.abs(grown.top - saved.top) < 3, JSON.stringify({ grown, saved }));
  await art.evaluate(a => { a.querySelector('#anchored-picture').remove(); a.scrollTop = 0; });
  await page.setViewportSize({ width: 1440, height: 900 });
  await settle(page);
}

// A centred button box can still have visibly high label ink. Measure the
// actual foreground bounds of each icon and text run in the browser PNG.
export async function footerInk(page, art) {
  const footer = art.locator(':scope > footer');
  const boxes = await footer.evaluate(f => {
    const base = f.getBoundingClientRect();
    const spans = [];
    for (const li of f.querySelectorAll('ul.bottom > li.item')) {
      const el = li.querySelector('a,button,time');
      if (!el || !el.offsetWidth) continue;
      const icon = el.querySelector('img,svg');
      const label = el.querySelector('span') || el.lastChild;
      const range = document.createRange();
      range.selectNodeContents(label);
      function x(rect) { return [rect.left - base.left, rect.right - base.left]; }
      // A single descender in "previous" extends five device pixels below
      // the other words on Linux. Measure long labels word by word so the
      // median reflects the line even when a font has deep descenders.
      const text = label.nodeType === Node.TEXT_NODE ? label : label.firstChild;
      const words = text?.nodeType === Node.TEXT_NODE && !text.nextSibling
        ? [...text.data.matchAll(/\S+/gu)] : [];
      const runs = words.length < 3 ? [x(range.getBoundingClientRect())] : words.map(match => {
        range.setStart(text, match.index);
        range.setEnd(text, match.index + match[0].length);
        return x(range.getBoundingClientRect());
      });
      spans.push([li.classList[1], icon && x(icon.getBoundingClientRect()), runs]);
    }
    return { width: base.width, height: base.height, spans };
  });
  const png = await footer.screenshot({ animations: 'disabled' });
  return page.evaluate(async ({ boxes, image }) => {
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(image), c => c.charCodeAt(0))], { type: 'image/png' }));
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    const scale = c.height / boxes.height;
    function center(bounds) {
      if (!bounds || bounds[0] === bounds[1]) return null;
      let top = c.height, bottom = 0;
      for (let y = Math.round(4 * scale); y < c.height - 4 * scale; y++) {
        for (let x = Math.round(bounds[0] * scale); x < Math.round(bounds[1] * scale); x++) {
          if (Math.abs(pixels[(y * c.width + x) * 4 + 1] - pixels[(y * c.width + 3) * 4 + 1]) > 80) {
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
            break;
          }
        }
      }
      return bottom ? (top + bottom + 1) / (2 * scale) : null;
    }
    return boxes.spans.map(([id, icon, runs]) => {
      const ys = runs.map(center).sort((a, b) => a - b);
      const mid = Math.floor(ys.length / 2);
      const label = ys.includes(null) ? null : (ys[mid] + ys[ys.length - 1 - mid]) / 2;
      return [id, center(icon), label];
    });
  }, { boxes, image: png.toString('base64') });
}

export async function checkActionAlignment(page, check) {
  const art = page.locator(active);
  await page.setViewportSize({ width: 1680, height: 900 });
  await openFirst(page);
  await art.locator('footer .mark-previous-as-read a').waitFor();
  await settle(page);
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme });
    await page.mouse.move(0, 0);
    await page.waitForTimeout(180);
    const centers = await footerInk(page, art);
    const expected = ['labels', 'tags', 'share', 'mark-previous-as-read', 'aurora-toc-item', 'aurora-focus-item', 'link'];
    const paired = expected.every(name => centers.some(([id, icon, label]) =>
      name === id && icon && label && Math.abs(icon - label) <= 1));
    const date = centers.find(([id]) => id === 'date');
    const dpr = await page.evaluate(() => devicePixelRatio);
    check(`Footer icon and label ink align within 1 CSS px (${dpr}x, ${colorScheme})`,
      paired && !!date && Math.abs(date[2] - centers[0][1]) <= 1, JSON.stringify(centers));
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1440, height: 900 });
}

export async function checkReadingEdges(page, check) {
  const art = page.locator(active);
  const toggle = art.locator('.aurora-toc-toggle');
  // Exercise pagehide independently of switching with j/k, including a tiny
  // scroll storm. Only a block address and numerical position may be saved.
  const feed = await art.evaluate(a => a.parentElement.dataset.feed);
  await art.evaluate(async a => {
    const host = Storage.prototype.setItem;
    window.positionWrites = 0;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('aurora_v3_positions:')) window.positionWrites++;
      return host.call(this, key, value);
    };
    for (let i = 1; i <= 12; i++) {
      a.scrollTop = i * 60;
      await new Promise(requestAnimationFrame);
    }
    Storage.prototype.setItem = host;
  });
  const writes = await page.evaluate(() => window.positionWrites);
  const old = await section(page);
  await openFirst(page, '&search=' + encodeURIComponent('深入打磨'));
  const search = await section(page);
  const stored = await page.evaluate(prefix => sessionStorage.getItem(prefix + location.pathname), positions);
  await openFirst(page, '&get=f_' + feed);
  const single = await section(page);
  check('Search and feed routes resume the same entry without per-frame storage or article text',
    writes === 0 && !!stored && !/https?:|深入打磨|宽表格/.test(stored) &&
    [search, single].every(s => s.id === old.id && Math.abs(s.top - old.top) <= 2),
    JSON.stringify({ old, search, single, writes }));
  await page.locator('#stream .flux_header').first().click();
  await page.locator(active).waitFor({ state: 'hidden' });
  await page.locator('#stream .flux_header').first().click();
  await settle(page);
  const reopened = await section(page);
  check('Closing and reopening the same row restores the block', Math.abs(reopened.top - old.top) <= 2, JSON.stringify(reopened));

  await openFirst(page, '&search=' + encodeURIComponent('精读样文'));
  const hidden = !(await toggle.count());
  const details = art.locator('details:not([open]) summary');
  await details.click();
  await toggle.waitFor({ timeout: 3500 });
  await toggle.click();
  const count = await art.locator('#aurora-toc button').count();
  await art.locator('.text > p').first().click({ position: { x: 2, y: 8 } });
  const closed = await art.locator('#aurora-toc').isHidden();
  await art.locator('details summary').last().click();
  await settle(page);
  check('Collapsed headings stay out of the outline, opening the disclosure reveals all six and outside click closes it',
    hidden && count === 6 && closed && !(await toggle.count()), JSON.stringify({ hidden, count, closed }));

  await openFirst(page);
  await art.evaluate(a => {
    const text = a.querySelector('.text');
    text.innerHTML = '<h2 id="same">Same</h2><strong>Bold</strong><h3 hidden>Hidden</h3><h3> </h3>' +
      '<h3>Same</h3><p>Body</p><h4 hidden>Last</h4>';
    a.parentElement.dispatchEvent(new CustomEvent('freshrss:openArticle', { bubbles: true }));
  });
  const two = await section(page);
  await art.evaluate(a => {
    const h = a.querySelector('h4');
    h.hidden = false;
    for (const p of a.querySelectorAll('.text > h2, .text > h3:not([hidden])')) {
      if (p.textContent.trim()) p.style.marginBottom = '1250px';
    }
  });
  await toggle.waitFor({ timeout: 3500 });
  await settle(page);
  const three = await section(page);
  await toggle.click();
  const actual = await art.locator('#aurora-toc button').allTextContents();
  await art.locator('#aurora-toc button').nth(1).click();
  await settle(page);
  const second = await art.evaluate(a => a.querySelector('.text h3:not([hidden]):nth-of-type(3)').getBoundingClientRect().top - a.getBoundingClientRect().top);
  check('Three semantic headings and three screens enable separate controls, even with duplicate text',
    !two.toc && two.bar === null && three.toc && three.bar === 0 &&
    actual.join('/') === 'Same/Same/Last' && Math.abs(second - 20) <= 2,
    JSON.stringify({ two, three, actual, second }));

  await page.evaluate(() => {
    const host = Storage.prototype;
    for (const method of ['getItem', 'setItem', 'removeItem']) {
      const orig = host[method];
      host[method] = function (key, ...args) {
        if (key.startsWith('aurora_v3_positions:')) throw new Error('Storage disabled for test');
        return orig.call(this, key, ...args);
      };
    }
  });
  await page.keyboard.press('j');
  await settle(page);
  await page.keyboard.press('k');
  await settle(page);
  const fallback = await section(page);
  check('Blocked session storage leaves section navigation and top-of-article fallback usable',
    fallback.id === three.id && fallback.top === 0 && fallback.toc, JSON.stringify(fallback));
}
