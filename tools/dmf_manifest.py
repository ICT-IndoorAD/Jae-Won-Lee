"""Indoor-AD 산출물 매니페스트 생성·검증 도구 (DMF dmf_integrity 사용).

dmf/modules.json 에 정의한 산출물 파일을 DMF 모듈로 보고,
  manifest_root (내용 식별자) · restrict_seal (불변 코어 봉인) · version_hash (이력 체인)
를 계산해 dmf/manifest.json 에 버전으로 쌓습니다. 각 커밋은 감사 해시 체인에도 기록됩니다.

사용법:
    export DMF_SRC=/path/to/DMF/src          # https://github.com/leecursion/DMF
    python3 tools/dmf_manifest.py commit --ticket IAD-1 --note "초기 산출물"
    python3 tools/dmf_manifest.py verify     # 이력·감사 체인·작업 트리 일치 여부 검사
    python3 tools/dmf_manifest.py proof code.analysis

외부 의존성: DMF의 dmf_integrity (표준 라이브러리만 사용)
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODULES_FILE = os.path.join(ROOT, "dmf", "modules.json")
MANIFEST_FILE = os.path.join(ROOT, "dmf", "manifest.json")
DEFAULT_ACTOR = "urn:indoor-ad:agent:team2"
RISK_TXT = {0: "R0 자동", 1: "R1 검토 1인", 2: "R2 검토 2인", 3: "R3 불변 코어 개정"}


def _load_dmf(src: str | None):
    for cand in filter(None, [src, os.environ.get("DMF_SRC"), os.path.join(ROOT, "..", "DMF", "src")]):
        if os.path.isdir(os.path.join(cand, "dmf_integrity")):
            sys.path.insert(0, os.path.abspath(cand))
            break
    try:
        import dmf_integrity  # noqa: F401
    except ImportError:
        sys.exit("dmf_integrity를 찾을 수 없습니다. DMF 저장소를 받은 뒤 --dmf-src 또는 DMF_SRC로 src 경로를 지정하세요.")
    import dmf_integrity as d
    from dmf_integrity.audit_chain import AuditEntry
    return d, AuditEntry


def _now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _read_json(path, default=None):
    if not os.path.isfile(path):
        return default
    with open(path, encoding="utf-8") as fp:
        return json.load(fp)


def _write_json(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fp:
        json.dump(obj, fp, ensure_ascii=False, indent=2)
        fp.write("\n")
    os.replace(tmp, path)


# ---------------------------------------------------------------- 모듈 ↔ JSON

def scan_modules(d, spec):
    """작업 트리의 실제 바이트로 ModuleRef 목록 생성 (H-3: 저장 바이트 그대로 해시)."""
    mods, paths, missing = [], {}, []
    for i, m in enumerate(spec["modules"]):
        full = os.path.join(ROOT, m["path"])
        if not os.path.isfile(full):
            missing.append(m["path"])
            continue
        with open(full, "rb") as fp:
            sha = d.content_sha256(fp.read())
        # depends_on 은 해시에 정렬되어 들어가므로 객체 비교도 정렬 기준으로 맞춘다
        mods.append(d.ModuleRef(m["module_id"], m["kind"], d.Mutability(m["mutability"]), i, sha,
                                tuple(sorted(m.get("depends_on", ())))))
        paths[m["module_id"]] = m["path"]
    return mods, paths, missing


def mod_to_json(m, path, size):
    return {**m.payload(), "path": path, "bytes": size}


def mod_from_json(d, j):
    return d.ModuleRef(j["module_id"], j["kind"], d.Mutability(j["mutability"]), j["ordinal"],
                       j["content_sha256"], tuple(j["depends_on"]))


def version_from_json(d, j, parent):
    mods = [mod_from_json(d, m) for m in j["modules"]]
    return d.build_version(j["document_id"], j["version_no"], parent, mods, j["metadata"])


def entry_from_json(AuditEntry, j):
    return AuditEntry(**j)


# ---------------------------------------------------------------- 검증

def verify_history(d, AuditEntry, data):
    """저장된 버전 체인과 감사 체인을 전부 재계산. 실패 시 예외."""
    recs, prev = [], None
    for j in data["versions"]:
        rec = version_from_json(d, j, prev)
        for f in ("manifest_root", "restrict_seal", "version_hash"):
            if rec.__getattribute__(f) != j[f]:
                raise ValueError(f"v{j['version_no']}: 저장된 {f}가 재계산 값과 다름 (변조)")
        if j["parent_version_hash"] != (prev.version_hash if prev else None):
            raise ValueError(f"v{j['version_no']}: 부모 연결 불일치")
        recs.append(rec)
        prev = rec
    d.verify_version_chain(recs)
    entries = [entry_from_json(AuditEntry, e) for e in data["audit"]]
    d.verify_chain(entries)
    return recs, entries


# ---------------------------------------------------------------- 명령

def cmd_commit(d, AuditEntry, args):
    spec = _read_json(MODULES_FILE)
    data = _read_json(MANIFEST_FILE, {"document": spec["document"], "versions": [], "audit": []})
    recs, entries = verify_history(d, AuditEntry, data)

    mods, paths, missing = scan_modules(d, spec)
    if missing:
        sys.exit("다음 산출물 파일이 없습니다: " + ", ".join(missing))
    head = recs[-1] if recs else None
    base = list(head.modules) if head else []
    meta = dict(spec["document"]["metadata"])

    if head and d.manifest_root(mods) == head.manifest_root:
        print(f"변경 없음 — v{head.version_no} manifest_root {head.manifest_root[:16]}…")
        return 0

    # Restrict 단계: 첫 버전은 기준선이므로 검사 대상 없음
    violations = d.check_restrictions(base, mods, allow_core_amendment=args.core_amendment) if head else []
    if violations:
        print("Restrict 위반 — 커밋 거부:")
        for v in violations:
            print(f"  {v.code:<20} {v.module_id:<18} {v.detail}")
        return 1
    risk = d.risk_floor(base, mods) if head else 1
    b = {m.module_id: m for m in base}
    changed = sorted(m.module_id for m in mods if b.get(m.module_id) != m)
    removed = sorted(set(b) - {m.module_id for m in mods})

    no = (head.version_no if head else 0) + 1
    rec = d.build_version(spec["document"]["document_id"], no, head, mods, meta)

    chain = d.AuditChain(spec["document"]["iri"], entries)
    at = args.at or _now()
    entry = chain.append(occurred_at=at, actor=args.actor, action="version.commit",
                         target=f"urn:indoor-ad:version:{rec.document_id}/{no}", ticket_id=args.ticket,
                         detail={"risk_floor": risk, "changed": changed, "removed": removed,
                                 "manifest_root": rec.manifest_root, "note": args.note or ""})

    data["document"] = spec["document"]
    data["versions"].append({
        "document_id": rec.document_id,
        "version_no": no,
        "parent_version_hash": rec.parent_version_hash,
        "committed_at": at,
        "ticket_id": args.ticket,
        "risk_floor": risk,
        "metadata": meta,
        "manifest_root": rec.manifest_root,
        "restrict_seal": rec.restrict_seal,
        "version_hash": rec.version_hash,
        "modules": [mod_to_json(m, paths[m.module_id], os.path.getsize(os.path.join(ROOT, paths[m.module_id])))
                    for m in mods],
    })
    data["audit"] = [{**e.__dict__, "detail": dict(e.detail)} for e in chain.entries]
    _write_json(MANIFEST_FILE, data)

    print(f"v{no} 커밋 완료 ({RISK_TXT[risk]})")
    print(f"  manifest_root  {rec.manifest_root}")
    print(f"  restrict_seal  {rec.restrict_seal}")
    print(f"  version_hash   {rec.version_hash}")
    print(f"  audit seq {entry.seq}  {entry.entry_hash}")
    print(f"  변경 모듈 {len(changed)}개: {', '.join(changed) or '-'}")
    return 0


def cmd_verify(d, AuditEntry, args):
    data = _read_json(MANIFEST_FILE)
    if not data or not data["versions"]:
        sys.exit("dmf/manifest.json 이 없습니다. 먼저 commit을 실행하세요.")
    recs, entries = verify_history(d, AuditEntry, data)
    head = recs[-1]
    print(f"버전 체인 OK ({len(recs)}개) · 감사 체인 OK ({len(entries)}건)")

    spec = _read_json(MODULES_FILE)
    mods, _, missing = scan_modules(d, spec)
    hm = {m.module_id: m for m in head.modules}
    drift = sorted(m.module_id for m in mods if hm.get(m.module_id) != m)
    drift += sorted(f"{k} (파일 없음)" for k in set(hm) - {m.module_id for m in mods})
    if not drift:
        print(f"작업 트리 = v{head.version_no} (manifest_root {head.manifest_root[:16]}…)")
        return 0
    print(f"작업 트리가 v{head.version_no}와 다릅니다: {', '.join(drift)}")
    vio = d.check_restrictions(list(head.modules), mods)
    for v in vio:
        print(f"  위반 {v.code:<20} {v.module_id}")
    if not vio:
        print(f"  다음 커밋 예상 위험도: {RISK_TXT[d.risk_floor(list(head.modules), mods)]}")
    return 2


def cmd_proof(d, AuditEntry, args):
    data = _read_json(MANIFEST_FILE)
    recs, _ = verify_history(d, AuditEntry, data)
    head = recs[-1]
    idx, size, path = d.module_proof(head.modules, args.module_id)
    m = next(m for m in head.modules if m.module_id == args.module_id)
    print(json.dumps({"version_no": head.version_no, "manifest_root": head.manifest_root,
                      "module": m.payload(), "index": idx, "tree_size": size, "audit_path": path},
                     ensure_ascii=False, indent=2))
    return 0


def main():
    ap = argparse.ArgumentParser(description="Indoor-AD 산출물 DMF 매니페스트")
    ap.add_argument("--dmf-src", help="DMF 저장소의 src 경로 (기본: $DMF_SRC 또는 ../DMF/src)")
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("commit", help="현재 작업 트리로 새 버전 생성")
    c.add_argument("--ticket", help="티켓 ID (예: IAD-1)")
    c.add_argument("--actor", default=DEFAULT_ACTOR, help="행위자 IRI")
    c.add_argument("--note", help="변경 사유")
    c.add_argument("--at", help="기록 시각 (RFC 3339 UTC, 기본: 현재)")
    c.add_argument("--core-amendment", action="store_true", help="불변 코어 개정 허용 (R3)")
    sub.add_parser("verify", help="이력·감사 체인·작업 트리 검증")
    p = sub.add_parser("proof", help="모듈 포함 증명 출력")
    p.add_argument("module_id")
    args = ap.parse_args()
    d, AuditEntry = _load_dmf(args.dmf_src)
    sys.exit({"commit": cmd_commit, "verify": cmd_verify, "proof": cmd_proof}[args.cmd](d, AuditEntry, args))


if __name__ == "__main__":
    main()
