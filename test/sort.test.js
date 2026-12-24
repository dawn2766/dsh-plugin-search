import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// The DSH client is a single classic script, not an ESM entry. Exercise its
// pure functions directly without a browser, React, or a DOM implementation.
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const math = source.slice(source.indexOf('function reordered('), source.indexOf('function useReorder('));
const { reordered, dropPosition } = runInNewContext(`${math}\n({ reordered, dropPosition })`);

test('every slot is reachable with equal heights, divider rounding or an expanded key panel', () => {
  for (const heights of [[50, 50, 50, 50, 50, 50], [50, 51, 51, 51, 51, 51], [72, 57, 583, 60, 51, 64]]) {
    const rows = heights.map((height, id) => ({ id, height, enabled: id % 2 === 0 }));
    for (const [from, row] of rows.entries()) {
      const others = rows.filter(item => item !== row);
      let top = 0;
      for (let to = 0; to < rows.length; to++) {
        const drop = dropPosition(heights, from, top);
        assert.equal(drop.to, to);
        assert.equal(drop.height, row.height);
        assert.equal(drop.dy, top - heights.slice(0, from).reduce((a, b) => a + b, 0));
        const next = reordered(rows, from, drop.to);
        assert.equal(next[to], row);
        assert.deepEqual(next.filter(item => item !== row), others);
        assert.equal(rows[from], row);
        if (to === from) assert.equal(next, rows);
        if (to < others.length) top += others[to].height;
      }
      assert.equal(dropPosition(heights, from, -1000).to, 0);
      assert.equal(dropPosition(heights, from, 5000).to, 5);
    }
  }
});

test('tiny movements keep the order, midpoint crossings move exactly one position', () => {
  const heights = [50, 350, 60];
  for (const top of [26, 49, 50, 54, 79]) assert.equal(dropPosition(heights, 1, top).to, 1);
  assert.equal(dropPosition(heights, 1, 24).to, 0);
  assert.equal(dropPosition(heights, 1, 81).to, 2);
  assert.equal(reordered(heights, 0, -1), heights);
  assert.equal(reordered(heights, 2, 3), heights);
});

test('only the plugin details page owns settings; no legacy arrow controls remain', () => {
  assert.match(source, /plugins\.bundle\.config/);
  assert.doesNotMatch(source, /settings\.section|ls-arrow|ls-order|moveUp|moveDown/);
  for (const locale of ['zh', 'en']) {
    const text = readFileSync(new URL(`../locale/${locale}.json`, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /设置 → 轻搜|Settings → Light Search/);
  }
});
