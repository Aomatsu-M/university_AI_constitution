"""Check catalog references and regional CSVs, optionally rebuilding data/all.csv."""

import argparse
import csv
import io
import json
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
MASTER = ROOT / "data/master.json"
OUTPUT = ROOT / "data/all.csv"
COLUMNS = (
    "地方 都道府県 大学ID 設置 大学名 大学別の確認状況 文書ID 資料区分 対象・用途 "
    "文書日付・対象年度 資料名・見出し 利用条件の要点 補足・再調査メモ "
    "公式資料URL 関連URL 検索先ドメイン 調査日"
).split()
REASONS = ("未着手", "取得失敗", "公開場所不明", "学内限定", "二次情報のみ")
READ_SCOPES = ("全文", "一部", "記録なし")
UNRECORDED_BATCHES = ("01", "02", "03")


def check(ok, message):
    if not ok:
        raise ValueError(message)


def index(items):
    result = {}
    for item in items:
        key = item["id"]
        check(key and key not in result, f"空のIDまたは重複ID {key!r}")
        result[key] = item
    return result


def build():
    data = json.loads(MASTER.read_text(encoding="utf-8"))
    schools = index(data["universities"])
    docs = index(data["documents"])
    sources = index(data["sources"])
    batches = index(data["batches"])
    leads = index(data["unverifiedDocuments"])
    for lead in leads.values():
        check(lead["universityId"] in schools, lead["id"])
        check(lead.get("reason") in REASONS, f"{lead['id']} の未確認の理由")
        check(lead.get("attempt") and lead.get("lastTriedOn"), f"{lead['id']} の試行記録")
    for item in data["resolvedLeads"]:
        check(item["documentId"] in docs and item["leadId"] not in leads, item["leadId"])
    for old in data["previousVersions"]:
        check(old["documentId"] in docs, old["documentId"])
    for sid, source in sources.items():
        link = urlsplit(source["url"])
        check(link.scheme in ("http", "https") and link.netloc, sid)

    by_school = {uid: set() for uid in schools}
    for did, doc in docs.items():
        ids, refs = doc["universityIds"], doc["sourceIds"]
        check(ids and len(set(ids)) == len(ids) and refs, did)
        check(doc["batch"] in batches and doc["summary"] and doc["tags"], did)
        check(all(s in sources for s in refs), did)
        check(sources[refs[0]]["role"] == "本文掲載先", did)
        check(doc.get("readScope") in READ_SCOPES, f"{did} の読んだ範囲")
        check(doc["readScope"] != "記録なし" or doc["batch"] in UNRECORDED_BATCHES,
              f"{did} の読んだ範囲が未記録")
        for uid in ids:
            check(uid in schools, f"{did} が未知の大学を参照 {uid}")
            by_school[uid].add(did)

    expected = set()
    for uid, ids in by_school.items():
        u = schools[uid]
        check(u["batch"] in batches, uid)
        check(set(u["scopes"]) == {docs[d]["scope"] for d in ids}, uid)
        expected.update((uid, did) for did in (ids or {""}))

    buf = io.StringIO(newline="")
    writer = csv.writer(buf, quoting=csv.QUOTE_ALL)
    writer.writerow(COLUMNS + ["適用範囲", "検索タグ", "調査回", "大学別の再調査メモ", "読んだ範囲"])
    seen = set()
    for file in sorted((ROOT / "batches").glob("*.csv")):
        check(file.with_suffix(".md").is_file(), f"{file.name} のレポートなし")
        with file.open(encoding="utf-8-sig", newline="") as stream:
            reader = csv.reader(stream)
            check(next(reader) == COLUMNS, f"{file.name} の列名")
            for row in reader:
                where = f"{file.name} 行{reader.line_num}"
                check(len(row) == len(COLUMNS), where)
                uid, did = row[2], row[6]
                key = (uid, did)
                check(key in expected and key not in seen, f"{where} {key}")
                seen.add(key)
                u, d = schools[uid], docs.get(did, {})
                check(file.name.startswith(u["batch"] + "-"), where)
                check(row[:6] == [u[k] for k in ("region", "prefecture", "id",
                                                  "sector", "name", "status")], where)
                check(row[15:] == [u["domain"], u["checkedOn"]], where)
                if did:
                    fields = ("kind", "audience", "dateLabel", "title", "summary", "note")
                    check(row[7:13] == [d[k] or "" for k in fields], where)
                    check(row[13] == sources[d["sourceIds"][0]]["url"], where)
                writer.writerow(row + [d.get("scope", ""), " / ".join(d.get("tags", [])),
                                       u["batch"], u["followUp"] or "",
                                       d.get("readScope", "")])
    check(seen == expected, f"地域別CSVの不足 {sorted(expected - seen)}")
    print(f"調査 {len(schools)}校、本文確認 {sum(map(bool, by_school.values()))}校、"
          f"{len(docs)}件、統合CSV {len(seen)}行（見出し除く）")
    print("適用範囲", dict(Counter(d["scope"] for d in docs.values())))
    print("本文未確認", len(leads), "旧版", len(data["previousVersions"]))
    print("未確認の理由", dict(Counter(x["reason"] for x in leads.values())))
    print("読んだ範囲", dict(Counter(d["readScope"] for d in docs.values())))
    pending = [x["id"] for x in leads.values() if x["reason"] in ("未着手", "取得失敗")]
    if pending:
        print("【要対応】次の地域へ進む前に本文を開く", ", ".join(pending))
    print("次回", data["nextBatch"])
    return buf.getvalue().encode("utf-8-sig")


def todo():
    data = json.loads(MASTER.read_text(encoding="utf-8"))
    names = {u["id"]: u["name"] for u in data["universities"]}
    first = {s["id"]: s["url"] for s in data["sources"]}
    print("## 本文を開けていない資料")
    for x in sorted(data["unverifiedDocuments"], key=lambda x: REASONS.index(x["reason"])):
        print(x["reason"], x["id"], names[x["universityId"]], x["title"], x["evidenceUrl"])
    print("\n## 全文を読んでいない資料")
    for x in data["documents"]:
        if x["readScope"] != "全文":
            print(x["readScope"], x["id"], names[x["universityIds"][0]], x["title"],
                  first[x["sourceIds"][0]])
    print("\n## 公開資料が見つかっていない大学")
    for u in data["universities"]:
        if u["status"] == "公開資料未発見":
            print(u["id"], u["name"], u["followUp"] or "")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="検証後に統合CSVを再生成")
    parser.add_argument("--todo", action="store_true", help="残りの作業を一覧表示")
    args = parser.parse_args()
    if args.todo:
        todo()
        raise SystemExit
    output = build()
    if args.write:
        OUTPUT.write_bytes(output)
    else:
        check(OUTPUT.read_bytes() == output, "統合CSVに差分あり。--write で更新してください。")
    print("OK")
