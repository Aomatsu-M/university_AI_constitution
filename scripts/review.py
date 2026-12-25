#!/usr/bin/env python3
"""判断材料（data/review/*.json）を追加・検証する。

  python3 scripts/review.py add 下書き.txt   下書きを取り込む（同じ大学は置き換える）
  python3 scripts/review.py check 下書き.txt 保存せずに書式だけ確かめる
  python3 scripts/review.py                 検証と件数
  python3 scripts/review.py todo [接頭辞]    まだ記録のない大学と文書のURL

下書きの書式（1校1まとまり）:
  @大学ID|指示がないとき|書き方|読んだ範囲|読んだ文書ID,読んだ文書ID
  G: 大学の立場を2〜3文で
  位: AIを何だと見ているか        学: 学びで何を大切にするか
  責: だれが判断し、責任を負うか   則: 学生のルール（特徴のあるもの）
  授: 授業と評価、教員への求め     支: 大学が用意するもの、進め方
  念: 理念、育てたい人、専門分野   他: 上に入らない特徴
  Q: 原文の短いことば（30字まで。1校に1つ）
  D: 登録済みの要点と違う点、直すべき点
"""
import collections, datetime, json, pathlib, re, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
DIR = ROOT/'data/review'
AX = {'位':'AIの位置付け','学':'学びの考え方','責':'判断と責任','則':'学生のルール','授':'授業と評価','支':'大学の支援と進め方','念':'理念と専門','他':'その他'}
DEFAULT = ['勧める','使える','教員に確かめる','使えない','書いていない']
TONE = ['利点が中心','利点と注意の両方','注意が中心','規則だけ']
READ = ['全文','一部','要点のみ']
M = json.loads((ROOT/'data/master.json').read_text(encoding='utf-8'))
U = {u['id']:u for u in M['universities']}
D = {x['id']:x for x in M['documents']}
OWN = collections.defaultdict(list)
for x in M['documents']:
    if x['scope']=='学内':
        for u in x['universityIds']: OWN[u].append(x)

def load():
    r = {}
    for p in sorted(DIR.glob('*.json')):
        for o in json.loads(p.read_text(encoding='utf-8')):
            assert o['id'] not in r, ('重複', o['id']); r[o['id']] = o
    return r
def save(r):
    g = collections.defaultdict(list)
    for k in sorted(r): g[k.split('-')[0]].append(r[k])
    for k, v in g.items():
        (DIR/f'{k}.json').write_text('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False) for o in v)+'\n]\n',encoding='utf-8')
def check(o):
    e = []; i = o['id']
    if i not in U: return [f'{i}: 大学IDがない']
    if o['noInstruction'] not in DEFAULT: e.append('指示がないとき')
    if o['tone'] not in TONE: e.append('書き方')
    if o['read'] not in READ: e.append('読んだ範囲')
    for d in o['docs']:
        if d not in D or i not in D[d]['universityIds']: e.append('文書ID '+d)
    if not o['docs']: e.append('文書IDなし')
    if not 25 <= len(o['gist']) <= 260: e.append(f"要点の長さ {len(o['gist'])}")
    if len(o['phrase']) > 30: e.append(f"引用が長い {len(o['phrase'])}")
    if not o['points']: e.append('観点がない')
    for p in o['points']:
        if p['axis'] not in AX.values() or not 4 <= len(p['text']) <= 160: e.append('観点 '+p['text'][:20])
    return [f"{i} {U[i]['name']}: {x}" for x in e]
def parse(t):
    out = []; o = None
    for l in t.splitlines():
        l = l.strip()
        if not l: continue
        if l[0]=='@':
            i, n, tone, rd, ds = (l[1:].split('|')+['']*4)[:5]
            o = {'id':i,'name':U[i]['name'] if i in U else '?','noInstruction':n,'tone':tone,'read':rd,'docs':[d.strip() for d in ds.split(',') if d.strip()],
                 'gist':'','points':[],'phrase':'','diff':'','reviewedOn':datetime.date.today().isoformat()}
            out.append(o); continue
        m = re.match(r'(G|Q|D|[位学責則授支念他])[:：]\s*(.+)', l); assert m and o, ('読めない行', l[:60])
        k, v = m.groups()
        if k=='G': o['gist'] = v
        elif k=='Q': o['phrase'] = v
        elif k=='D': o['diff'] = v
        else: o['points'].append({'axis':AX[k],'text':v})
    return out
if __name__ == '__main__':
    a = sys.argv[1:]; r = load()
    if a[:1]==['add']:
        new = [o for f in a[1:] for o in parse(pathlib.Path(f).read_text(encoding='utf-8'))]
        bad = [x for o in new for x in check(o)]
        if bad: print('\n'.join(bad)); sys.exit('取り込みを中止')
        for o in new: r[o['id']] = o
        save(r); print('取り込み', len(new))
    if a[:1]==['check']:
        new = [o for f in a[1:] for o in parse(pathlib.Path(f).read_text(encoding='utf-8'))]
        print('\n'.join(x for o in new for x in check(o)) or 'OK', len(new), '校'); sys.exit()
    if a[:1]==['todo']:
        for i in sorted(OWN):
            if i in r or (len(a)>1 and not i.startswith(tuple(a[1:]))): continue
            print(f"# {i} {U[i]['name']}")
            S = {s['id']:s for s in M['sources']}
            for x in sorted(OWN[i], key=lambda x:str(x['documentDate'] or x['year'] or ''), reverse=True):
                print(f"  {x['id']} [{x['audience']}] {x['dateLabel']} {x['title']} | {S[x['sourceIds'][0]]['url']} | 登録済み: {x['summary']} / {x['note'] or ''}")
        sys.exit()
    bad = [x for o in r.values() for x in check(o)]
    print('\n'.join(bad) or 'OK', f"\n記録 {len(r)}校 / 方針のある大学 {len(OWN)}校、残り {len([i for i in OWN if i not in r])}校")
    for k in ('noInstruction','tone','read'): print(k, dict(collections.Counter(o[k] for o in r.values())))
    sys.exit(bool(bad))
