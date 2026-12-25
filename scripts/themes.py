#!/usr/bin/env python3
"""判断材料の短い文に、まとまりの記号を付けて管理する。記号の意味は docs/theme-guide.md。

  python3 scripts/themes.py export 観点の1字… > 下書き   まだ記号のない文を「大学ID<TAB>観点<TAB>文」で出す
  python3 scripts/themes.py add 下書き.tsv…             「大学ID<TAB>観点<TAB>文<TAB>記号[,記号]」を取り込む
  python3 scripts/themes.py                             検証と集計（記号ごとの大学数）
保存先は data/themes.csv。文を書き直すと、その文の記号は外れるので、付け直す。
"""
import csv, glob, json, os, re, sys, collections
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); F=R+'/data/themes.csv'
AX={'位':'AIの位置付け','学':'学びの考え方','責':'判断と責任','則':'学生のルール','授':'授業と評価','支':'大学の支援と進め方','念':'理念と専門','他':'その他'}
def codes():
    return dict(re.findall(r'^\| ([A-Z]\d+) \| ([^|]+?) \|',open(R+'/docs/theme-guide.md',encoding='utf-8').read(),re.M))
def points():
    P={}
    for f in sorted(glob.glob(R+'/data/review/*.json')):
        for x in json.load(open(f,encoding='utf-8')):
            for p in x['points']: P[(x['id'],p['axis'],p['text'])]=x['name']
    return P
def load():
    if not os.path.exists(F): return {}
    return {(r['大学ID'],r['観点'],r['文']):r['記号'].split(' ') for r in csv.DictReader(open(F,encoding='utf-8-sig'))}
def save(M,P):
    with open(F,'w',encoding='utf-8-sig',newline='') as h:
        w=csv.writer(h); w.writerow(['大学ID','大学名','観点','記号','文'])
        for k in P:
            if k in M: w.writerow([k[0],P[k],k[1],' '.join(M[k]),k[2]])
def main():
    a=sys.argv[1:]; P=points(); M=load(); C=codes()
    if a and a[0]=='export':
        for k in P:
            if k not in M and (len(a)==1 or k[1] in [AX[c] for c in a[1:]]): print('\t'.join(k))
        return
    if a and a[0]=='add':
        ok=bad=0
        for f in a[1:]:
            for n,l in enumerate(open(f,encoding='utf-8'),1):
                if not l.strip(): continue
                c=l.rstrip('\n').split('\t'); k=tuple(c[:3]); v=[x for x in re.split(r'[, ]+',c[3].strip())] if len(c)>3 else []
                if k not in P or not 1<=len(v)<=2 or any(x not in C for x in v): bad+=1; print('不正',f,n,l[:90].rstrip()); continue
                M[k]=v; ok+=1
        save(M,P); print('取り込み',ok,'不正',bad)
    miss=[k for k in P if k not in M]; stale=[k for k in M if k not in P]
    print('文',len(P),'記号なし',len(miss),'元の文がない',len(stale))
    U=collections.defaultdict(set)
    for k,v in M.items():
        for c in v: U[c].add(k[0])
    for c in C:
        if U[c]: print(c,C[c],len(U[c]),'校')
if __name__=='__main__':
    try: main()
    except BrokenPipeError: sys.stderr.close()
