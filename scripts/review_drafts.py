"""第1軸と第2軸21候補の確認資料を作る。適用案は手作業で指定した短文だけを参照する。"""
import argparse
import csv
import io
import json
from collections import Counter
from phase4 import ROOT, IDEAS, checked_rows

TOPICS = {
    '第1軸': ['原則利用可', '原則利用不可', '指示・許可が必要', '確認・相談を求める', '確認を推奨', '保留'],
    **{code: ['適用候補', '保留'] for code in IDEAS},
    'A1': ['適用候補', '位置付けのみ', '保留'],
}


def descriptions():
    # 案3から名称と読み分けだけを取得。大学例や旧判定は参照しない。
    info = {'第1軸': ['指示がないとき', '学部の授業課題・レポートの原則と行動。確認の推奨・義務・許可を分ける。丸写しの禁止や申告だけで可否を決めない。']}
    for line in (ROOT/'docs/label-kangaekata-draft3.md').read_text(encoding='utf-8').splitlines():
        cells = [s.strip() for s in line.split('|')]
        if len(cells) >= 5 and cells[1] in IDEAS:
            info[cells[1]] = cells[2:4]
    # 旧案の記号を保ち、相談後の名称と追加候補だけを更新する。
    info['B2'] = ['学習のプロセスを重要視する', '調べる、考える、試す、書き直すなどの過程自体に学習上の価値を置く。丸写しの禁止だけでは判断しない。']
    info['B9'] = ['学びの主体は学生である', '学生自身が考え学ぶことを教育の原則や目標とする。AIを使うかの判断、提出者の責任や本人作成の規定だけでは判断しない。']
    if info.keys() != TOPICS.keys():
        raise ValueError('案3の候補名と記号を確認してください')
    info['A1'][1] = '対話で考えや理解を深める目的・方法を求める。回数は問わず、相棒などの位置付けだけの例は分ける。'
    info['B3'] = ['まず自分で考えてからAIを使う', 'まず自分の案や予想を作り、その後AIを使う。比較のほか、相談や見直しも含む。']
    result = {}
    for code, states in TOPICS.items():
        title, rule = info[code]
        result[code] = dict(title=title, rule=rule, states=states,
                            group='教員による説明' if code in ('C6', 'C7') else '',
                            agreed=code in ('第1軸', 'A1', 'B3'))
    return result


def build():
    schools = {}
    for uid, name, number, read, text, *_ in checked_rows():
        school = schools.setdefault(uid, dict(name=name, read=read, points={}, drafts={}))
        school['points'][number] = text
    with (ROOT/'docs/phase4-decisions.tsv').open(encoding='utf-8') as stream:
        reader = csv.reader(stream, delimiter='\t')
        next(reader)
        for uid, topic, state, numbers, reason, issue in reader:
            school = schools[uid]
            refs = [int(n) for n in numbers.split(',')]
            if (not issue.strip() or (state == '保留') != (issue != '—') or topic in school['drafts'] or state not in TOPICS[topic] or not reason.strip()
                    or len(refs) != len(set(refs)) or not set(refs) <= school['points'].keys()
                    or (school['read'] == '要点のみ' and state != '保留')):
                raise ValueError((uid, topic, state, refs))
            school['drafts'][topic] = dict(state=state, refs=refs, reason=reason, issue=issue)

    if any('第1軸' not in school['drafts'] for school in schools.values()):
        raise ValueError('第1軸の検討記録が不足しています')
    # 既存21候補に当てはめなかった場合も、その理由と参照文を別に保存する。
    notes = {}
    with (ROOT/'docs/phase4-unassigned.tsv').open(encoding='utf-8') as stream:
        for uid, num, focus, reason in list(csv.reader(stream, delimiter='\t'))[1:]:
            if uid in notes or int(num) not in schools[uid]['points'] or not focus or not reason:
                raise ValueError((uid, num, focus))
            notes[uid] = dict(num=int(num), focus=focus, reason=reason)
    if notes.keys() != {uid for uid, s in schools.items() if len(s['drafts']) == 1}:
        raise ValueError('第2軸の候補別記録と確認メモの重複・欠落')
    options = {}
    with (ROOT/'docs/phase4-options.tsv').open(encoding='utf-8') as stream:
        for code, title, other, note in list(csv.reader(stream, delimiter='\t'))[1:]:
            if code in options or code == other or other not in IDEAS or not title or not note:
                raise ValueError(code)
            options[code] = dict(title=title, other=other, note=note)
    if list(options) != list(IDEAS):
        raise ValueError('見直し案の候補記号を確認')
    evidence = io.StringIO()
    summary = csv.writer(evidence, lineterminator='\n')
    summary.writerow(['大学ID','大学名','読解範囲','候補','共通見出し','現行案','状態','着目点・保留理由の区分','検討理由','短文番号','整理した短文','ローカル詳細'])
    titles = descriptions()
    for uid, school in schools.items():
        for code in list(IDEAS) + ['']:
            if code and code in school['drafts']:
                d = school['drafts'][code]
                fields = [code,titles[code]['group'],titles[code]['title'],d['state'],d['issue'],d['reason']]
                refs = sorted(d['refs'])
            elif not code and uid in notes:
                m = notes[uid]
                fields = ['', '', '', '候補への適用を見送り', m['focus'], m['reason']]
                refs = [m['num']]
            else:
                continue
            summary.writerow([uid,school['name'],school['read'],*fields,' '.join(map(str,refs)),
                              '\n'.join(f'短文{n}　{school["points"][n]}' for n in refs),
                              f'http://127.0.0.1:8000/#u-{uid.lower()}/p{refs[0]}'])
    records = list(csv.reader(io.StringIO(evidence.getvalue())))[1:]
    if len(records) != len(notes)+sum(len(s['drafts'])-1 for s in schools.values()) or {r[0] for r in records} != schools.keys():
        raise ValueError('第2軸の参照表の件数不一致')
    print('第2軸',len(schools),'校',len(records),'行、うち確認メモ',len(notes),'校')
    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(['大学ID','大学名','読解範囲'] +
                    [f'{t} {field}' for t in TOPICS for field in ('適用案','短文番号','理由・留意点','保留の論点')])
    for uid, school in schools.items():
        line = [uid, school['name'], school['read']]
        for topic in TOPICS:
            draft = school['drafts'].get(topic)
            if draft:
                line.extend([draft['state'], ' '.join(map(str, draft['refs'])), draft['reason'], draft['issue']])
            else:
                line.extend(['未判定', '', '個別案なし。非該当を意味しない', ''])
        writer.writerow(line)
    drafts = {uid: s['drafts'] for uid,s in schools.items()}
    payload = json.dumps(drafts, ensure_ascii=False, indent=1) + '\n'
    csv_rows = list(csv.reader(io.StringIO(output.getvalue())))[1:]
    if json.loads(payload) != drafts or [row[0] for row in csv_rows] != list(schools):
        raise ValueError('大学IDまたは適用案の変換不一致')
    if sum(len(d) for d in drafts.values()) != sum(sum(row[i] != '未判定' for i in range(3, len(row), 4)) for row in csv_rows):
        raise ValueError('適用案の件数不一致')
    for t in TOPICS:
        print(t, dict(Counter(d[t]['state'] if t in d else '未判定' for d in drafts.values())))
    return {ROOT/'docs/phase4-schools.csv': output.getvalue().encode('utf-8-sig'),
            ROOT/'docs/phase4-ideas.csv': evidence.getvalue().encode('utf-8-sig'),
            ROOT/'site/ideas.json': (json.dumps(dict(notes=notes, options=options), ensure_ascii=False, indent=1)+'\n').encode(),
            ROOT/'site/review.json': payload.encode(),
            ROOT/'site/topics.json': (json.dumps(titles, ensure_ascii=False, indent=1)+'\n').encode()}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    for path, data in build().items():
        if args.write:
            path.write_bytes(data)
        if path.read_bytes() != data:
            raise ValueError(f'再生成が必要です {path}')
