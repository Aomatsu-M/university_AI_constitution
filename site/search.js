// 表示用の原文と検索用の文字列を分け、短文番号は大学内の配列順を使う。
export const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

export function indexSchool(u) {
  const names = [{name:u.n}, ...u.al.map(a => typeof a === 'string' ? {name:a} : a)];
  return {
    names: names.map(a => ({...a, key:normalize(a.name)})),
    texts: u.points.map(p => normalize(p.text))
  };
}

export function matchesFilters(u, s) {
  return (!s.pref || (s.pref.startsWith('@') ? u.g === s.pref.slice(1) : u.p === s.pref))
    && (!s.sector || u.s === s.sector)
    && (!s.status || u.status === s.status)
    && (!s.year || (u.y && (s.year === 'old' ? u.y <= 2023 : u.y >= +s.year)))
    && (!s.dirs.length || s.dirs.includes(u.dir))
    && s.fs.every(f => u.f.includes(f));
}

export const queryWords = q => q.trim().split(/\s+/).map(normalize).filter(Boolean);

export function search(schools, s) {
  const words = queryWords(s.q);
  const contains = key => words.every(w => key.includes(w));
  const rows = [];
  let count = 0;
  for (const u of schools) {
    if (!matchesFilters(u, s)) continue;
    const name = words.length && s.scope !== 'text' && u.index.names.find(a => contains(a.key));
    const hits = [];
    if (words.length && s.scope !== 'name') {
      u.index.texts.forEach((text, i) => {
        if (contains(text)) hits.push(i);
      });
    }
    if (words.length && !name && !hits.length) continue;
    count += hits.length;
    rows.push({u, name, hits});
  }
  if (s.sort === 'new') rows.sort((a,b) => b.u.nd.localeCompare(a.u.nd));
  if (s.sort === 'name') rows.sort((a,b) => a.u.n.localeCompare(b.u.n,'ja'));
  return {rows, count, words};
}
