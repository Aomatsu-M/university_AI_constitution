#!/usr/bin/env python3
"""短文全件の読み合わせ用索引。大学への判定やラベル付与は行わない。"""
import argparse
import csv
import hashlib
import io
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'docs/phase4-points.csv'

# それぞれ独立に全文を照合。小さな表現の違いと否定は短文に戻って読む。
CONDITIONS = {
    '指示不在の表現': '指示(?:が|の)?(?:な[いくけし]|無[いくけし])|指示(?:が)?(?:出て|示されて|されて)いない|特段の指示',
    '許可': '許可|承認|認められた|認めた場合|無断',
    '確認・相談': '相談|問い合わ|教員.{0,12}(?:確認|確かめ|尋ね)|担当者.{0,8}(?:確認|確かめ)|確認を取',
    '指示・授業別': '指示|授業ごと|科目ごと|シラバス|担当者|担当教員|出題者',
    '発想・情報収集': '発想|着想|アイデア|アイディア|情報収集|情報を集め|調べもの|調べ物|資料探し|検索|ブレインストーミング|壁打ち',
    '作成・生成': '下書き|素案|草案|文章生成|生成文|作らせ|書かせ|代筆|作成|生成した|本文|構成案|執筆|書いてもら',
    '推敲・校正': '推敲|校正|添削|校閲|見直し|書き直|翻訳|文章の修正|手直し|文法',
    '提出・転用': '提出|そのまま|自作|自分のもの|丸写し|転用|コピペ|貼り付|剽窃|盗用|成果物|課題|レポート',
    '申告・記録': '申告|開示|明記|書き添|書き記|履歴|報告|記録|使用を示|利用を示|使った部分',
    '制限の表現': '禁じ|禁止|認めな|使えな|使わな|不可|不正|許されな|制限|いけない|控える',
    '推奨の表現': '勧め|推奨|望まし|推進|奨励|積極的',
    '対象・時期の確認': '試験|テスト|卒論|卒業|学位|大学院|修士|博士|入試|出願|研究|実習|教職員|教員向け|職員|業務|学部|学科|一部の|特定の|2027|予定',
}

# 案3の記号は読み比べ先。語が出るだけでは案の条件を満たすとは限らない。
IDEAS = {
    'A1': '壁打ち|相棒|パートナー|対話|やり取り|やりとり|議論の相手|反論|相談相手|伴走|深める相手|考える相手|共創の|協働相手',
    'A2': '発想|着想|表現を広|表現の幅|創造|アイデア|アイディア|創作|新しい視点|新たな視点',
    'A3': 'リテラシー|活用能力|活用力|使い方を学|使い方を教|活用法を学|使いこな|学修の対象|学習の対象|AI.{0,12}(?:学ぶ|学び方|習得|学習目標|身に[つ付]け)',
    'A4': '将来|これからの|社会で|社会に|共生|共存|時代|人材|仕事で|社会人|職業|未来',
    'A5': '知性|人間とは|人間の役割|人間の価値|人間にしか|人の役割|問い直|人間らし|人間の創造',
    'B1': '問いを|問いの|問いかけ|課題を発見|問題を見つけ|問題を発見|疑問を持|問う力',
    'B2': '試行錯誤|過程|プロセス|考え抜|書き直|苦労|悩む|悩んで|考える経験|書く経験',
    'B3': 'まず自|先に自|自分.{0,18}(?:からAI|考えてから|考えた後|先に|比べ|比較)|自案|自力で.{0,12}(?:から|後)|出力を予|考え抜いた後|使う前に|質問する前|AIに.{0,8}前に|考えた上で|考えたうえで|比べ|比較|考えてから|自分で考えた|考えをまとめてから',
    'B4': '吟味|批判的|判断力|真偽|見極め|検証.{0,15}(?:力|鍛|学)|確かめ.{0,12}(?:力|鍛|育)',
    'B5': '基礎|知識と教養|専門知識|専門性|前提|基本的な知識|知識が|知識を持|あらかじめ|身につけておく',
    'B6': '体験|感情|気持ち|経験|自分の思い|振り返|内省|感想',
    'B7': '仲間|友人|他者|人との|人と人|人間同士|議論|話し合|教員との|学生同士|対面で',
    'B8': '使わず|使わない|独力|自力|頼らず|頼らない|に頼ると|使用しない|用いず|自分の力で',
    'B9': '主体|自律|自主|能動|学びの主|学ぶのは|自ら学|学びの本質|学修の本質|学習の本質|自分で考え|自分の頭|自ら考え|自ら問い|自ら調べ|自分で調べ|自分で学|自分の学び|自らの学|自学|学生自身|思考の代行|自分の言葉',
    'C1': '自己判断|自己決定|自分で判断|自ら判断|学生.{0,8}(?:決め|判断|選択)|使うか|使うかどうか|利用するか|裁量',
    'C2': '使いたくない|使わない学生|使わない人|選択肢|代替|代わりの|別の方法|不利益|強制|望まない',
    'C3': '誠実|公正|学問.{0,6}倫理|学術倫理|インテグリティ|正直',
    'C4': '評価.{0,12}(?:本人|できな|難し|妨げ|損な|正し)|本人.{0,14}(?:評価|理解|成果|力)|学修成果|学習成果|何を測|測れ|測る|口頭試問',
    'C5': '有料|無料|料金|通信環境|経済的|利用環境|格差|機会の平等|公平|不公平|費用|環境の差',
    'C6': '説明責任|教員.{0,18}(?:使った|使用した|活用した|開示|明か|明記|説明|教材|採点)|教員自身|学生に開示',
    'C7': '理由|ねらい|趣旨|意図|教育目的|目的を伝|目的を示|目的を説明|教育上の目的',
}


def lookup(patterns, text):
    return [key for key, pattern in patterns.items() if re.search(pattern, text)]


def index_rows():
    seen = set()
    for path in sorted((ROOT / 'data/review').glob('*.json')):
        for school in json.loads(path.read_text(encoding='utf-8')):
            uid = school['id']
            if uid in seen or not school['points']:
                raise ValueError(uid)
            seen.add(uid)
            for number, point in enumerate(school['points'], 1):
                text = point['text']
                if not text.strip():
                    raise ValueError((uid, number))
                first = lookup(CONDITIONS, text)
                second = lookup(IDEAS, text)
                if '指示不在の表現' in first:
                    caution = '不在時に何を求めるか確認'
                elif '許可' in first:
                    caution = '許可の対象と例外を確認'
                elif first:
                    caution = '指示がない場合への適用は未確認'
                else:
                    caution = '索引語外・非該当とは限らない'
                if '対象・時期の確認' in first:
                    caution += '／対象・時期に注意'
                yield [uid, school['name'], number, school['read'], text,
                       '／'.join(first), caution, ' '.join(second),
                       '目的・理由と対象を確認' if second else '索引語外・非該当とは限らない',
                       f'http://127.0.0.1:8000/#u-{uid.lower()}/p{number}']


def attach_notes(rows):
    """相談メモを短文番号に展開し、検索式と個別確認の対応を点検する。"""
    notes = {}
    by_ref = {f'{r[0]}.{r[2]}': r for r in rows}
    path = ROOT / 'docs/phase4-notes.tsv'
    with path.open(encoding='utf-8') as stream:
        reader = csv.reader(stream, delimiter='\t')
        next(reader)
        for topic, refs, reason in reader:
            if topic not in {*IDEAS, '指示不在', '工程', '独自'} or not reason:
                raise ValueError((topic, reason))
            for ref in refs.split():
                if ref not in by_ref or topic in notes.setdefault(ref, {}):
                    raise ValueError((topic, ref))
                notes[ref][topic] = reason + (f'（対照 {refs}）' if ' ' in refs else '')
    for topic in ['指示不在', 'A1', 'B3']:
        expected = {ref for ref, row in by_ref.items()
                    if (topic in row[5] if topic == '指示不在' else topic in row[7].split())}
        reviewed = {ref for ref, items in notes.items() if topic in items}
        if not expected <= reviewed:
            raise ValueError((topic, expected - reviewed))
        print(topic, '索引語一致', len(expected), '通読で追加', len(reviewed - expected))
    if not all(any(code in n for n in notes.values()) for code in IDEAS):
        raise ValueError('21候補のいずれかに読み合わせ例がありません')
    for ref, row in by_ref.items():
        row.insert(-1, '／'.join(f'【{k}】{v}' for k, v in notes.get(ref, {}).items()))
    print('個別メモ', len(notes), '短文', len({r.split('.')[0] for r in notes}), '校')


def checked_rows():
    rows = list(index_rows())
    ids = {r[0] for r in rows}
    if (len(ids), len(rows), len(IDEAS)) != (483, 3032, 21):
        raise ValueError('対象校・短文・候補数を確認してください')
    # 同じ件数で短文の順序や文言が変わっても、古いメモを誤って結び付けない。
    source = json.dumps([[r[0], r[2], r[4]] for r in rows], ensure_ascii=False)
    if hashlib.sha256(source.encode()).hexdigest() != 'e4cae3c062334b73158ff013502c1c4c8f7d0619c7f443c77ea81d2b037ea8ae':
        raise ValueError('短文が通読時と異なります。参照番号とメモを再確認してください')
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='索引を生成する')
    args = parser.parse_args()
    rows = checked_rows()
    ids = {r[0] for r in rows}
    attach_notes(rows)
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator='\n')
    writer.writerow(['大学ID','大学名','短文番号','読解範囲','短文','第1軸の検索語群','第1軸の確認点',
                     '第2軸の参照先（未判定）','第2軸の確認点','読み合わせメモ（抜粋・未判定）','ローカル詳細'])
    writer.writerows(rows)
    content = buf.getvalue().encode('utf-8-sig')
    if list(csv.reader(io.StringIO(content.decode('utf-8-sig'))))[1:] != [[str(x) for x in r] for r in rows]:
        raise ValueError('CSV変換前後が不一致')
    if args.write:
        OUTPUT.write_bytes(content)
    if OUTPUT.read_bytes() != content:
        raise ValueError('索引が最新の短文または検索式と一致しません')
    print(len(ids), '校', len(rows), '件、2軸の索引を照合 OK')
    for col in (5, 7):
        print('索引語外', sum(not r[col] for r in rows))
    print('両軸とも索引語外', sum(not r[5] and not r[7] for r in rows))


if __name__ == '__main__':
    main()
