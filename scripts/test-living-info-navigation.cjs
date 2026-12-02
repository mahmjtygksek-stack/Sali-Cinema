const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

// Exercise the actual keyboard handler; only DOM/layout and activation are stubbed.
const source = fs.readFileSync('src/components/LivingInfoView.tsx', 'utf8');
const navigation = source.indexOf('/* ---------- klavye navigasyonu ---------- */');
const start = source.indexOf('const handleKeyDown =', navigation);
const end = source.indexOf('window.addEventListener("keydown", handleKeyDown', start);
assert.ok(start > navigation && end > start);
const handler = ts.transpileModule(source.slice(start, end), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 }
}).outputText;

function fixture(counts, wide = true) {
  const split = {};
  const decks = counts.map(count => ({ cards: Array(count).fill({}), closest: () => counts.length > 1 ? split : null }));
  let clicks = 0;
  const context = {
    zone: 'actions', actionIndex: 0, deckIndex: 0, cardIndex: 0,
    shellOpenRef: { current: false }, goBackRef: { current() {} },
    root: { scrollTo() {}, querySelector: () => ({ click() { clicks++; } }) },
    window: { matchMedia: () => ({ matches: wide }) },
    getDecks: () => decks, getDeckCards: deck => deck.cards,
    activateAction(index) { context.zone = 'actions'; context.actionIndex = Math.max(0, Math.min(2, index)); },
    activateCard(deck, card) {
      context.zone = 'deck'; context.deckIndex = deck;
      context.cardIndex = Math.max(0, Math.min(decks[deck].cards.length - 1, card));
    }
  };
  vm.createContext(context);
  vm.runInContext(handler + '\nthis.keyHandler = handleKeyDown;', context);
  return {
    context, resize(value) { wide = value; },
    key(key) { context.keyHandler({ key, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} }); },
    position() { return [context.zone, context.deckIndex, context.cardIndex]; },
    clicks() { return clicks; }
  };
}

for (const count of [1, 3]) {
  const f = fixture([count, 5]);
  f.key('ArrowDown');
  for (let i = 1; i < count; i++) f.key('ArrowRight');
  assert.deepEqual(f.position(), ['deck', 0, count - 1]);
  f.key('ArrowRight');
  assert.deepEqual(f.position(), ['deck', 1, 0], 'right edge enters similar titles');
  f.key('ArrowLeft');
  assert.deepEqual(f.position(), ['deck', 0, count - 1], 'left edge returns to last series card');
  f.key('ArrowRight'); f.key('ArrowRight');
  assert.deepEqual(f.position(), ['deck', 1, 1], 'normal movement stays in its own shelf');
  f.key('End'); f.key('ArrowRight');
  assert.deepEqual(f.position(), ['deck', 1, 4], 'last shelf does not wrap');
  f.key('Enter'); assert.equal(f.clicks(), 1);
  f.key('Home'); assert.equal(f.context.zone, 'actions');
  f.key('ArrowRight'); assert.equal(f.context.actionIndex, 1);
  f.context.shellOpenRef.current = true;
  f.key('ArrowDown'); assert.equal(f.context.zone, 'actions', 'source modal owns keys');
}
const narrow = fixture([1, 5], false);
narrow.key('ArrowDown'); narrow.key('ArrowRight');
assert.deepEqual(narrow.position(), ['deck', 0, 0], 'stacked shelves keep horizontal bounds');
narrow.key('ArrowDown'); assert.deepEqual(narrow.position(), ['deck', 1, 0]);
narrow.key('ArrowLeft'); assert.deepEqual(narrow.position(), ['deck', 1, 0]);
narrow.resize(true); narrow.key('ArrowLeft'); assert.deepEqual(narrow.position(), ['deck', 0, 0], 'resize is detected without reopening');
const single = fixture([1]);
single.key('ArrowDown'); single.key('ArrowRight'); single.key('ArrowLeft');
assert.deepEqual(single.position(), ['deck', 0, 0]);
console.log('LivingInfo keyboard PASS: shelf boundaries, return, normal movement, stacked layout, resize, single shelf, Enter and modal isolation.');
