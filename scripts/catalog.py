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
    writer.writerow(COLUMNS + ["適用範囲", "検索タグ", "調査回", "大学別の再調査メモ"])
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
                                       u["batch"], u["followUp"] or ""])
    check(seen == expected, f"地域別CSVの不足 {sorted(expected - seen)}")
    print(f"調査 {len(schools)}校、本文確認 {sum(map(bool, by_school.values()))}校、"
          f"{len(docs)}件、統合CSV {len(seen)}行（見出し除く）")
    print("適用範囲", dict(Counter(d["scope"] for d in docs.values())))
    print("本文未確認", len(leads), "旧版", len(data["previousVersions"]))
    print("次回", data["nextBatch"])
    return buf.getvalue().encode("utf-8-sig")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="検証後に統合CSVを再生成")
    args = parser.parse_args()
    output = build()
    if args.write:
        OUTPUT.write_bytes(output)
    else:
        check(OUTPUT.read_bytes() == output, "統合CSVに差分あり。--write で更新してください。")
    print("OK")
