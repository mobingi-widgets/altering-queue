// model.js - get_altering_works -> the six facilities and their queues (pure; main.js reads, renderer.js draws).
//  - The facilities are the game's six, always in this order; a work at a facility not listed here (a new one after a
//    game update) gets a row of its own after them.
//  - A facility holds at most LIMIT works (the game refuses an 8th - measured 2026-09-18), run one after another.
//  - A work's length (가공 시간): the game gives a work that has not started its full time as RemainingSeconds, so the
//    length of a product at a facility is learned from those (measured 12-11: 목재+ 360 s where the client's sheet says
//    1080 - the sheet's numbers are not what the game runs). A running work whose length was never seen: what it had
//    left when first seen (its ring starts empty then, never ahead of the game).
'use strict';

const LIMIT = 7;
const FACILITIES = ['금속 가공 시설', '목재 가공 시설', '옷감 가공 시설', '가죽 가공 시설', '약품 가공 시설', '식재료 가공 시설'];
const SHORT = (facility) => facility.replace(/\s*가공 시설$/, '');

const stateOf = (w) => (w.IsCompleted || w.State === 'Completed' ? 'done' : w.State === 'InProgress' ? 'run' : 'wait');
const seconds = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);

// the connector's answer -> [{ name, facility, state: done | run | wait, left }] (the game's order) | throws
function readWorks(response) {
  const list = Array.isArray(response) ? response : response?.works;
  if (!Array.isArray(list)) throw new Error('get_altering_works 응답에 works가 없습니다');
  return list.filter((w) => w && typeof w.DisplayName === 'string' && typeof w.FacilityName === 'string').map((w) => {
    const state = stateOf(w);
    return { name: w.DisplayName, facility: w.FacilityName, state, left: state === 'done' ? 0 : seconds(w.RemainingSeconds) };
  });
}

const key = (facility, name) => `${facility}|${name}`;

// what a read teaches about lengths: every waiting work's full time -> a new map (the old one when nothing changed)
function learn(lengths, works) {
  let next = lengths;
  for (const w of works) {
    if (w.state !== 'wait' || !w.left) continue;
    const k = key(w.facility, w.name);
    if (next[k] === w.left) continue;
    if (next === lengths) next = { ...lengths };
    next[k] = w.left;
  }
  return next;
}

// a running work first seen without a known length: what it had left then (keyed by the work's place, kept while it
// runs) - firstSeen is main.js's own map, updated here
function lengthOf(w, lengths, firstSeen) {
  const known = lengths[key(w.facility, w.name)];
  if (w.state !== 'run') return known ?? null;
  if (known && known >= w.left) return known;
  const seen = firstSeen.get(key(w.facility, w.name));
  if (seen && seen >= w.left) return seen;
  firstSeen.set(key(w.facility, w.name), w.left);
  return w.left;
}

// the works -> the facilities: { facility, short, works: [{ name, state, left, length }], done, running, waiting,
// next (s to the running one's end | null), all (s until all end | null) } - left as of the read (the page counts down)
function facilities(works, lengths = {}, firstSeen = new Map()) {
  const names = [...FACILITIES, ...new Set(works.map((w) => w.facility).filter((f) => !FACILITIES.includes(f)))];
  for (const k of [...firstSeen.keys()]) if (!works.some((w) => w.state === 'run' && key(w.facility, w.name) === k)) firstSeen.delete(k);
  return names.map((facility) => {
    const queue = works.filter((w) => w.facility === facility)
      .map((w) => ({ name: w.name, state: w.state, left: w.left, length: lengthOf(w, lengths, firstSeen) }));
    const run = queue.find((w) => w.state === 'run');
    const waiting = queue.filter((w) => w.state === 'wait');
    const all = run && run.left != null && waiting.every((w) => w.left != null)
      ? run.left + waiting.reduce((n, w) => n + w.left, 0) : null;
    return { facility, short: SHORT(facility), works: queue, done: queue.filter((w) => w.state === 'done').length,
      running: run ? 1 : 0, waiting: waiting.length, next: run?.left ?? null, all };
  });
}

// one facility's finished work to name in complete_altering_work (it collects every finished one there) | null
const collectName = (facility, works) => works.find((w) => w.facility === facility && w.state === 'done')?.name ?? null;

// lengths.json as saved -> only "facility|product": whole seconds 1 s - 7 days
function cleanLengths(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) if (/^[^|]+\|[^|]+$/.test(k) && Number.isInteger(v) && v > 0 && v <= 7 * 86400) out[k] = v;
  return out;
}

module.exports = { LIMIT, FACILITIES, SHORT, readWorks, learn, facilities, collectName, cleanLengths, key };
