#!/usr/bin/env python3
"""全大学を1校1行にまとめた data/overview.csv を作り直す。元データを直したら実行する（overview.csv は手で直さない）。"""
import csv, glob, json, os, re, collections
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
d=json.load(open(R+'/data/master.json',encoding='utf-8')); S={s['id']:s['url'] for s in d['sources']}
V={x['id']:x for f in glob.glob(R+'/data/review/*.json') for x in json.load(open(f,encoding='utf-8'))}
D={r['大学ID']:r['方向'] for r in csv.DictReader(open(R+'/data/direction.csv',encoding='utf-8-sig'))}
C=dict(re.findall(r'^\| ([A-Z]\d+) \| ([^|]+?) \|',open(R+'/docs/theme-guide.md',encoding='utf-8').read(),re.M))
T=collections.defaultdict(list)
for r in csv.DictReader(open(R+'/data/themes.csv',encoding='utf-8-sig')):
    for c in r['記号'].split():
        if c not in T[r['大学ID']]: T[r['大学ID']].append(c)
W=collections.defaultdict(list)
for x in d['documents']:
    if x['scope']=='学内':
        for u in x['universityIds']: W[u].append(x)
with open(R+'/data/overview.csv','w',encoding='utf-8-sig',newline='') as h:
    w=csv.writer(h); w.writerow(['大学ID','大学名','都道府県','設置','調査状況','いまの方向','指示がないとき','書きぶり','読んだ範囲','概要','タグの候補','文書の最新年','主な文書','URL'])
    for u in d['universities']:
        i=u['id']; v=V.get(i,{}); L=W[i]; y=max([x['year'] or 0 for x in L] or [0])
        w.writerow([i,u['name'],u.get('prefecture',''),u['sector'],u['status'],D.get(i,''),v.get('noInstruction',''),v.get('tone',''),v.get('read',''),v.get('gist',''),
          '／'.join(f'{c} {C[c]}' for c in T[i] if not c.endswith('0') or c.endswith('10')),y or '',L[0]['title'] if L else '',S[L[0]['sourceIds'][0]] if L else ''])
print('data/overview.csv',len(d['universities']),'校、概要あり',len(V),'校')
