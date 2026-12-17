'use strict';

// 아이콘: the queue shows works by the game's names, some with their source in brackets ('철괴(철 광석)').
// The bracket picks nothing — the picture is the product's (1.0.1: these showed blank or the default colour).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const icons = require('../src/item-icons.js');

const BRACKETED = [
  ['철괴(광석)', '철괴'], ['철괴(철 광석)', '철괴'],
  ['광휘의 결정(유령 반딧불이)', '광휘의 결정'], ['광휘의 결정(달무늬 사슴벌레)', '광휘의 결정'],
  ['불꽃의 결정(석양나비)', '불꽃의 결정'], ['얼음의 결정(흰얼음풍뎅이)', '얼음의 결정'],
  ['전기의 결정(낙엽나방)', '전기의 결정'], ['봉인의 결정(황혼잠자리)', '봉인의 결정'],
];

test('a bracketed work name gets the product\'s picture', () => {
  for (const [name, product] of BRACKETED) {
    const icon = icons.iconOf(name, '가공');
    assert.ok(icon && typeof icons.glyphs[icon.g] === 'function', `${name}: no picture`);
    assert.deepStrictEqual(icon, icons.iconOf(product, '가공'), `${name}: not ${product}'s picture`);
  }
});

test('the crystals keep their own colours', () => {
  const colours = BRACKETED.slice(2).map(([name]) => icons.iconOf(name, '가공').a);
  assert.strictEqual(new Set(colours).size, 5, colours.join(' '));
});

test('names without brackets are unchanged', () => {
  assert.strictEqual(icons.iconOf('강철괴', '가공').g, 'ingot');
  assert.strictEqual(icons.iconOf('철괴', '가공').g, 'ingot');
});

// item-icons.js is one file in three apps. Compared only when the other apps' folders lie beside this one.
test('item-icons.js is the same file as in the other apps', () => {
  const text = (file) => fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const own = text(path.join(__dirname, '..', 'src', 'item-icons.js'));
  for (const other of ['relentless-automation', 'homework-helper', 'altering-queue']) {
    const file = path.join(__dirname, '..', '..', other, 'src', 'item-icons.js');
    if (fs.existsSync(file)) assert.ok(text(file) === own, `${other}/src/item-icons.js differs: copy one over the others`);
  }
});
