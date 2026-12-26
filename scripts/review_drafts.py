"""合意した3論点の確認資料を作る。適用案は手作業で指定した短文だけを参照する。"""
import argparse
import csv
import io
import json
from collections import Counter
from phase4 import ROOT, checked_rows

TOPICS = {
    '第1軸': ['原則利用可', '原則利用不可', '指示・許可が必要', '確認・相談を求める', '確認を推奨', '保留'],
    'A1': ['適用候補', '位置付けのみ', '保留'],
    'B3': ['適用候補', '保留'],
}


def build():
    schools = {}
    for uid, name, number, read, text, *_ in checked_rows():
        school = schools.setdefault(uid, dict(name=name, read=read, points={}, drafts={}))
        school['points'][number] = text
    with (ROOT/'docs/phase4-decisions.tsv').open(encoding='utf-8') as stream:
        reader = csv.reader(stream, delimiter='\t')
        next(reader)
        for uid, topic, state, numbers, reason in reader:
            school = schools[uid]
            refs = [int(n) for n in numbers.split(',')]
            if (topic in school['drafts'] or state not in TOPICS[topic] or not reason.strip()
                    or len(refs) != len(set(refs)) or not set(refs) <= school['points'].keys()
                    or (school['read'] == '要点のみ' and state != '保留')):
                raise ValueError((uid, topic, state, refs))
            school['drafts'][topic] = dict(state=state, refs=refs, reason=reason)

    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(['大学ID','大学名','読解範囲'] +
                    [f'{t} {field}' for t in TOPICS for field in ('適用案','短文番号','理由・留意点')])
    for uid, school in schools.items():
        line = [uid, school['name'], school['read']]
        for topic in TOPICS:
            draft = school['drafts'].get(topic)
            if draft:
                line.extend([draft['state'], ' '.join(map(str, draft['refs'])), draft['reason']])
            else:
                line.extend(['未判定', '', '個別案なし。非該当を意味しない'])
        writer.writerow(line)
    drafts = {uid: s['drafts'] for uid,s in schools.items()}
    payload = json.dumps(drafts, ensure_ascii=False, indent=1) + '\n'
    csv_rows = list(csv.reader(io.StringIO(output.getvalue())))[1:]
    if json.loads(payload) != drafts or [row[0] for row in csv_rows] != list(schools):
        raise ValueError('大学IDまたは適用案の変換不一致')
    for t in TOPICS:
        print(t, dict(Counter(d[t]['state'] if t in d else '未判定' for d in drafts.values())))
    return {ROOT/'docs/phase4-schools.csv': output.getvalue().encode('utf-8-sig'),
            ROOT/'site/review.json': payload.encode()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    for path, data in build().items():
        if args.write:
            path.write_bytes(data)
        if path.read_bytes() != data:
            raise ValueError(f'再生成が必要です {path}')
