#!/usr/bin/env python3
"""大学マスター、旧分類と大学別の短文記録 から、サイト用の site/data.json を作る。

方向（1校に1つ）は direction.csv に人手で記録したものを使う。
特徴（複数）は、学内向けの文書のタグと要点・補足の文から、下の規則で付ける。
"""
import collections, csv, json, pathlib, re
ROOT = pathlib.Path(__file__).resolve().parent.parent
M = json.loads((ROOT/'data/master.json').read_text(encoding='utf-8'))
DIR = {'積極的に使う':'A','条件を守れば使える':'C','担当教員が決める':'T','許可がなければ使えない':'P','注意点を示す':'N'}
rows = {r['大学ID']:r for r in csv.DictReader(open(ROOT/'data/direction.csv',encoding='utf-8-sig'))}

LEVEL = set('HK-U27 KK-U07 KK-U16 CB-U22 TK-U01 TK-U114 KT-U32 OS-U06 OS-U28 FK-U01 OT-U05 OW-U07'.split())
CAUTION = r'(判定|検出|判別)(ツール|に)[^。]*(過信|断定|頼ら|信じすぎ|誤り|限界|確実では|正確では|証拠)'
def feats(uid, docs):
    tag = {t for x in docs for t in x['tags']}
    txt = ' '.join(x['summary']+' '+(x['note'] or '') for x in docs)
    has = lambda r: re.search(r, txt) is not None
    rules = [
        ('declare', '利用申告' in tag),
        ('nocopy', bool(tag & {'丸写し','全文生成'})),
        ('teacher', has(r'担当教員|担当者の|教員の(指示|方針|判断)|授業ごと|科目ごと|授業によって')),
        ('level', uid in LEVEL),
        ('syllabus', has('シラバス')),
        ('oral', '口頭試問' in tag or has(r'口頭(試問|での(説明|確認|質疑)|で説明)|口述試験|小テスト(や口述|の併用|を組み合わせ|を併)')),
        ('nodetect', has(CAUTION)),
        ('log', '履歴保存' in tag),
        ('penalty', has(r'懲戒|停学|退学|処罰|処分|訓告')),
        ('exam', '試験' in tag),
        ('thesis', '卒論・学位論文' in tag),
        ('translate', '翻訳' in tag),
        ('examples', bool(tag & {'アイデア出し','校正','学習支援','プログラミング','要約'})),
        ('input', bool(tag & {'個人情報'})),
        ('contract', has(r'Gemini|Copilot|NotebookLM|大学(が|契約の?)(契約|提供|用意|管理|安全)|大学契約|契約した')),
        ('clinic', has(r'患者|実習')),
        ('research', '研究' in tag),
        ('work', '業務' in tag),
        ('staff', any('教' in x['audience'].replace('教育','') for x in docs)),
    ]
    return [k for k, ok in rules if ok]

src = {s['id']:s for s in M['sources']}
prev, leads, by = (collections.defaultdict(list) for _ in range(3))
for p in M['previousVersions']: prev[p['documentId']].append({'l':p['versionLabel'],'u':p['url']})
for l in M['unverifiedDocuments']: leads[l['universityId']].append({'t':l['title'],'s':l['status'],'u':l['evidenceUrl'],'r':l['reason']})
for x in M['documents']:
    for u in x['universityIds']: by[u].append(x)
def doc(x):
    o = {'id':x['id'],'sc':x['scope'],'k':x['kind'],'a':x['audience'],'t':x['title'],'d':x['documentDate'] or x['dateLabel'] or '',
         'y':x['year'],'s':x['summary'],'n':x['note'] or '','r':x['readScope'],
         'l':[{'r':src[i]['role'],'u':src[i]['url']} for i in x['sourceIds']]}
    if prev[x['id']]: o['p'] = prev[x['id']]
    return o
# 短文は大学単位の記録。配列の位置を変えず、個々の文書とは結び付けない。
reviews = {}
for path in sorted((ROOT/'data/review').glob('*.json')):
    for record in json.loads(path.read_text(encoding='utf-8')):
        uid = record['id']
        if uid in reviews:
            raise ValueError(f'短文記録の大学ID重複 {uid}')
        reviews[uid] = record

ids = {u['id'] for u in M['universities']}
expected = {u['id'] for u in M['universities'] if u['status'] in ('学内', '学内・入試', '法人共通')}
if len(ids) != len(M['universities']) or expected != reviews.keys():
    raise ValueError(f'大学IDの重複または短文の結合漏れ {expected ^ reviews.keys()}')

out = []
for u in M['universities']:
    ds = sorted(by[u['id']], key=lambda x: str(x['documentDate'] or x['year'] or ''), reverse=True)
    own = [x for x in ds if x['scope']=='学内']
    r = rows.get(u['id'])
    assert bool(own)==bool(r), ('方向の記録と文書が合わない', u['id'])
    if r: assert r['根拠の文書ID'] in {x['id'] for x in own} and r['大学名']==u['name'], u['id']
    o = {'id':u['id'],'n':u['name'],'al':u['aliases'],'p':u['prefecture'],'g':u['region'],'s':u['sector'],'c':u['checkedOn'],
         'dir':DIR[r['方向']] if r else '', 'b':r['根拠の文書ID'] if r else '',
         'f':(feats(u['id'],own) if own else []) + (['entry'] if any(x['scope']=='入試' for x in ds) else []),
         'docs':[doc(x) for x in ds], 'leads':leads[u['id']]}
    review = reviews.get(u['id'])
    if review and (review['name'] != u['name'] or not review['points']
                   or not set(review['docs']) <= {x['id'] for x in own}):
        raise ValueError(f"短文記録の大学名・短文・文書IDを確認 {u['id']}")
    o.update(status=u['status'], points=review['points'] if review else [],
             read=review['read'] if review else '', reviewDocs=review['docs'] if review else [])
    ys = [x['year'] for x in own if x['year']]
    o['y'] = max(ys) if ys else None
    out.append(o)
counts = (len(out), sum(bool(o['points']) for o in out), sum(len(o['points']) for o in out))
if counts != (793, 483, 3032):
    raise ValueError(f'対象校・短文のある大学・短文件数が想定と異なります {counts}')
print('対象校・短文のある大学・短文件数', counts)
(ROOT/'site/data.json').write_text('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False,separators=(',',':')) for o in out)+'\n]\n',encoding='utf-8')
print(len(out),'校', collections.Counter(o['dir'] for o in out))
print(collections.Counter(f for o in out for f in o['f']).most_common())
