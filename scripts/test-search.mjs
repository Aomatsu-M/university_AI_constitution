// リポジトリ直下で node scripts/test-search.mjs を実行する（Node.js 22.7以降）。
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {indexSchool, search} from '../site/search.js';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const schools = read('site/data.json');
const reviews = readdirSync('data/review').filter(f => f.endsWith('.json'))
  .flatMap(f => read('data/review/' + f));
const byId = new Map(schools.map(u => [u.id, u]));
assert.equal(byId.size, 793);
assert.equal(schools.length, byId.size);
assert.equal(reviews.length, 483);
for (const u of schools) u.index = indexSchool(u);

const find = (q, filters={}) => search(schools, {q, dirs:[], fs:[], ...filters});
assert.equal(find('').rows.length, 793);
let total = 0;
for (const r of reviews) {
  const u = byId.get(r.id);
  assert.deepEqual(u.points, r.points);
  assert.deepEqual(u.reviewDocs, r.docs);
  assert.equal(u.read, r.read);
  for (const [i, point] of r.points.entries()) {
    const result = find(point.text, {scope:'text'});
    assert(result.rows.some(row => row.u.id === r.id && row.hits.includes(i)), r.id + ' ' + i);
    total++;
  }
}
assert.equal(total, 3032);
for (const u of schools) {
  for (const name of [u.n, ...u.al.map(a => a.name || a)]) {
    const result = find(name, {scope:'name'});
    assert(result.rows.some(row => row.u.id === u.id), name);
    assert.equal(result.count, 0);
  }
}
for (const q of ['口頭試問','自分','判定ツール','著作権','壁打ち']) {
  const expected = reviews.flatMap(r => r.points
    .flatMap((p,i) => p.text.includes(q) ? [r.id + '/' + i] : []));
  const {rows,count} = find(q, {scope:'text'});
  assert.deepEqual(rows.flatMap(({u,hits}) => hits.map(i => u.id + '/' + i)).sort(), expected.sort());
  assert.equal(count, expected.length);
  console.log(q, rows.length, '校', count, '件');
}
assert.equal(find('Ａｉ').count, find('ai').count);
assert.equal(find('知性', {pref:'北海道', sector:'国立', status:'学内'}).count, 1);
assert.equal(find('', {status:'公開資料未発見'}).rows.length, 255);
console.log('全校・別名・短文の照合 OK');
