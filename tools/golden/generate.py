"""
Golden recurrence suite generator (prompt 02 §15.1). NEVER shipped.

Uses an independent mature implementation -- python-dateutil's rrule on naive wall-clock times,
plus zoneinfo -- to compute expected occurrences, and writes
packages/core/test/golden/recurrence.json. The TypeScript engine must reproduce every case.

How local times become instants (must match RFC 5545 §3.3.5 and core/time):
  zoneinfo with fold=0: a time in a DST gap uses the offset BEFORE the transition (= shifted
  forward by the gap); an ambiguous time takes the first (earlier) instant.

A DTSTART that falls in a DST gap is replaced by its shifted wall time, because core stores the
anchor as an instant (decision log N11).

Semantics aligned with core (decision log N10): DTSTART is always the first occurrence. To keep
dateutil comparable, every case's DTSTART is moved to the rule's first generated occurrence
("synchronised"), where the two definitions agree.

UNTIL for timed series is a UTC instant compared exactly: it is removed before calling dateutil
and applied afterwards to the converted instants.

Usage:  python tools/golden/generate.py   (requires python-dateutil, tzdata)
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from dateutil.rrule import rrulestr

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "packages" / "core" / "test" / "golden" / "recurrence.json"

ZONES = [
    "America/New_York",
    "Europe/London",
    "Asia/Kolkata",
    "Australia/Lord_Howe",
    "Pacific/Apia",
    "UTC",
]

# (template, local dtstart). {UNTIL} is filled with a UTC instant derived from the case.
TEMPLATES: list[tuple[str, str]] = [
    ("FREQ=DAILY;COUNT=10", "2026-03-01T02:30"),
    ("FREQ=DAILY;INTERVAL=3;COUNT=20", "2026-03-02T09:00"),
    ("FREQ=DAILY;BYHOUR=9,17;COUNT=20", "2026-10-20T09:00"),
    ("FREQ=DAILY;BYMONTH=1,3;COUNT=40", "2026-01-25T08:15"),
    ("FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR;COUNT=15", "2026-03-25T01:30"),
    ("FREQ=DAILY;BYHOUR=1,2,3;BYMINUTE=0,30;COUNT=24", "2026-03-27T01:00"),
    ("FREQ=WEEKLY;COUNT=10", "2026-03-03T02:30"),
    ("FREQ=WEEKLY;BYDAY=MO,WE,FR;COUNT=20", "2026-09-28T07:00"),
    ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=MO;COUNT=12", "2026-08-02T09:00"),
    ("FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,SU;WKST=SU;COUNT=12", "2026-08-02T09:00"),
    ("FREQ=WEEKLY;INTERVAL=3;BYDAY=TU,TH;COUNT=15", "2026-02-03T18:45"),
    ("FREQ=WEEKLY;BYDAY=SA,SU;BYHOUR=10;COUNT=10", "2026-10-03T10:00"),
    ("FREQ=WEEKLY;BYDAY=TU,TH;UNTIL={UNTIL}", "2026-03-03T02:30"),
    ("FREQ=MONTHLY;COUNT=12", "2026-01-15T14:00"),
    ("FREQ=MONTHLY;BYMONTHDAY=31;COUNT=12", "2026-01-31T09:00"),
    ("FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=12", "2026-01-31T09:00"),
    ("FREQ=MONTHLY;BYMONTHDAY=1,-1;COUNT=12", "2026-01-01T00:00"),
    ("FREQ=MONTHLY;BYMONTHDAY=-3;COUNT=8", "2026-01-29T12:00"),
    ("FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=10", "2026-01-15T11:00"),
    ("FREQ=MONTHLY;BYDAY=2TU;COUNT=12", "2026-01-13T19:00"),
    ("FREQ=MONTHLY;BYDAY=-1FR;COUNT=12", "2026-01-30T17:00"),
    ("FREQ=MONTHLY;BYDAY=1MO,-1MO;COUNT=12", "2026-01-05T08:00"),
    ("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=12", "2026-01-30T16:00"),
    ("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1,-1;COUNT=12", "2026-01-01T16:00"),
    ("FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13;COUNT=5", "2026-02-13T20:00"),
    ("FREQ=MONTHLY;INTERVAL=2;BYDAY=TU;COUNT=10", "2026-01-06T10:30"),
    ("FREQ=MONTHLY;BYDAY=SA,SU;BYMONTHDAY=-1,-2;COUNT=6", "2026-01-31T09:00"),
    ("FREQ=MONTHLY;BYHOUR=2;BYMINUTE=30;BYMONTHDAY=8,29;COUNT=12", "2026-01-08T02:30"),
    ("FREQ=MONTHLY;INTERVAL=18;COUNT=5", "2026-02-28T23:30"),
    ("FREQ=YEARLY;COUNT=5", "2026-07-04T12:00"),
    ("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3", "2028-02-29T09:00"),
    ("FREQ=YEARLY;BYDAY=20MO;COUNT=3", "2026-05-18T09:00"),
    ("FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO;COUNT=3", "2026-05-11T09:00"),
    ("FREQ=YEARLY;BYWEEKNO=1,52,53;BYDAY=MO;COUNT=8", "2026-01-05T09:00"),
    ("FREQ=YEARLY;BYWEEKNO=1,52,53;BYDAY=MO;WKST=SU;COUNT=8", "2026-01-05T09:00"),
    ("FREQ=YEARLY;BYWEEKNO=-1;BYDAY=TH;COUNT=5", "2026-12-24T09:00"),
    ("FREQ=YEARLY;BYYEARDAY=1,100,200;COUNT=9", "2026-01-01T06:00"),
    ("FREQ=YEARLY;BYYEARDAY=-1,-306;COUNT=6", "2026-02-28T06:00"),
    ("FREQ=YEARLY;BYMONTH=3;BYDAY=TH;COUNT=8", "2026-03-05T09:00"),
    ("FREQ=YEARLY;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8;COUNT=4", "2026-11-03T07:00"),
    ("FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8;COUNT=3", "2028-11-07T07:00"),
    ("FREQ=YEARLY;BYMONTH=3;BYDAY=2SU;COUNT=5", "2026-03-08T02:00"),
    ("FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU;COUNT=5", "2026-10-25T01:30"),
    ("FREQ=YEARLY;BYMONTH=12;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=5", "2026-12-31T17:00"),
    ("FREQ=YEARLY;BYMONTH=1,7;BYMONTHDAY=1;COUNT=6", "2026-01-01T00:00"),
    ("FREQ=YEARLY;UNTIL={UNTIL}", "2026-03-29T01:30"),
]

# Infinite rules evaluated in a window far from DTSTART (exercises fast-forward / seek).
WINDOWED: list[tuple[str, str, str, str]] = [
    ("FREQ=DAILY", "2020-01-01T09:00", "2026-03-01T00:00:00Z", "2026-04-15T00:00:00Z"),
    ("FREQ=DAILY;INTERVAL=7", "2019-06-03T02:30", "2026-02-15T00:00:00Z", "2026-05-01T00:00:00Z"),
    ("FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,FR", "2018-01-02T18:00", "2026-10-01T00:00:00Z", "2026-12-01T00:00:00Z"),
    ("FREQ=WEEKLY;BYDAY=SU;BYHOUR=1,2;BYMINUTE=30", "2021-01-03T01:30", "2026-03-01T00:00:00Z", "2026-04-15T00:00:00Z"),
    ("FREQ=MONTHLY;BYDAY=2TU", "2015-01-13T19:00", "2026-01-01T00:00:00Z", "2027-01-01T00:00:00Z"),
    ("FREQ=MONTHLY;BYMONTHDAY=31", "2016-01-31T09:00", "2026-01-01T00:00:00Z", "2026-12-31T00:00:00Z"),
    ("FREQ=MONTHLY;INTERVAL=5;BYMONTHDAY=-1", "2010-01-31T09:00", "2025-06-01T00:00:00Z", "2027-06-01T00:00:00Z"),
    ("FREQ=YEARLY", "2000-02-29T09:00", "2024-01-01T00:00:00Z", "2033-01-01T00:00:00Z"),
    ("FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "2001-03-25T01:30", "2025-01-01T00:00:00Z", "2028-01-01T00:00:00Z"),
    ("FREQ=YEARLY;BYWEEKNO=1;BYDAY=MO,SU", "2010-01-04T09:00", "2025-12-01T00:00:00Z", "2027-02-01T00:00:00Z"),
    ("FREQ=DAILY;BYHOUR=9;BYMINUTE=0", "2011-12-25T09:00", "2011-12-27T00:00:00Z", "2012-01-03T00:00:00Z"),
]

# Date series (calendar periods): expansion by date, no zone.
DATE_SERIES: list[tuple[str, str]] = [
    ("FREQ=YEARLY;COUNT=6", "2026-12-25"),
    ("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=29;COUNT=3", "2028-02-29"),
    ("FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1;COUNT=6", "2026-02-28"),
    ("FREQ=MONTHLY;BYMONTHDAY=31;COUNT=10", "2026-01-31"),
    ("FREQ=MONTHLY;BYMONTHDAY=-1;COUNT=12", "2026-01-31"),
    ("FREQ=MONTHLY;BYDAY=1MO;COUNT=12", "2026-01-05"),
    ("FREQ=WEEKLY;BYDAY=SA,SU;COUNT=10", "2026-12-05"),
    ("FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;UNTIL=20270301", "2026-12-04"),
    ("FREQ=DAILY;INTERVAL=10;COUNT=40", "2026-01-01"),
    ("FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU;COUNT=5", "2026-03-29"),
    ("FREQ=YEARLY;BYWEEKNO=53;COUNT=3", "2026-12-28"),
    ("FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=12", "2026-01-30"),
    ("FREQ=YEARLY;BYYEARDAY=-1;COUNT=4", "2026-12-31"),
    ("FREQ=YEARLY;UNTIL=20300101", "2026-01-01"),
]

UTC = timezone.utc


def to_instant(local: datetime, zone: str) -> datetime:
    return local.replace(tzinfo=ZoneInfo(zone), fold=0).astimezone(UTC)


def iso(dt: datetime) -> str:
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def local_rule_occurrences(rule: str, dtstart: datetime, limit: int = 4000) -> list[datetime]:
    out = []
    for i, d in enumerate(rrulestr(rule, dtstart=dtstart, cache=False)):
        if i >= limit:
            break
        out.append(d)
    return out


def strip_until(rule: str) -> tuple[str, str | None]:
    m = re.search(r";?UNTIL=([^;]+)", rule)
    if not m:
        return rule, None
    return rule.replace(m.group(0), ""), m.group(1)


def timed_case(case_id: str, rule: str, dtstart_s: str, zone: str, window: tuple[str, str] | None) -> dict | None:
    dtstart = datetime.fromisoformat(dtstart_s)
    base_rule, until = strip_until(rule)
    # Synchronise DTSTART with the rule (see module docstring).
    first = local_rule_occurrences(base_rule, dtstart, 1)
    if not first:
        return None
    if first[0] != dtstart:
        dtstart = first[0]
    # core stores the anchor as an instant: a DTSTART inside a DST gap is stored shifted forward,
    # so the series continues at the shifted wall time (decision log N11). Mirror that here.
    resolved = to_instant(dtstart, zone).astimezone(ZoneInfo(zone)).replace(tzinfo=None)
    if resolved != dtstart:
        dtstart = resolved
    locals_ = local_rule_occurrences(base_rule, dtstart, 600 if window is None else 20000)
    if until is not None:
        until_dt = datetime.strptime(until, "%Y%m%dT%H%M%SZ").replace(tzinfo=UTC)
    else:
        until_dt = None
    instants: list[datetime] = []
    last = None
    for loc in locals_:
        inst = to_instant(loc, zone)
        if until_dt is not None and inst > until_dt:
            break
        if last is not None and inst <= last:
            continue  # two local times mapped to one instant by a DST gap: keep the first
        instants.append(inst)
        last = inst
    if window is None:
        w0 = to_instant(dtstart, zone) - timedelta(days=1)
        w1 = datetime(2045, 1, 1, tzinfo=UTC)
    else:
        w0 = datetime.fromisoformat(window[0].replace("Z", "+00:00"))
        w1 = datetime.fromisoformat(window[1].replace("Z", "+00:00"))
    expected = [iso(i) for i in instants if w0 <= i < w1]
    return {
        "id": case_id,
        "kind": "timed",
        "rrule": rule,
        "zone": zone,
        "dtstart": dtstart.strftime("%Y-%m-%dT%H:%M:%S"),
        "window": [iso(w0), iso(w1)],
        "expected": expected,
    }


def date_case(case_id: str, rule: str, dtstart_s: str) -> dict:
    dtstart = datetime.fromisoformat(dtstart_s)
    base_rule, until = strip_until(rule)
    first = local_rule_occurrences(base_rule, dtstart, 1)
    dtstart = first[0]
    dates = local_rule_occurrences(base_rule, dtstart, 600)
    if until is not None:
        until_d = datetime.strptime(until, "%Y%m%d")
        dates = [d for d in dates if d <= until_d]
    return {
        "id": case_id,
        "kind": "date",
        "rrule": rule,
        "dtstart": dtstart.strftime("%Y-%m-%d"),
        "window": ["1900-01-01T00:00:00Z", "2100-01-01T00:00:00Z"],
        "expected": [d.strftime("%Y-%m-%d") for d in dates],
    }


def fill_until(rule: str, dtstart_s: str, zone: str) -> str:
    """UNTIL = exactly the 5th occurrence's instant (tests inclusivity)."""
    if "{UNTIL}" not in rule:
        return rule
    base = rule.replace(";UNTIL={UNTIL}", "")
    occ = local_rule_occurrences(base, datetime.fromisoformat(dtstart_s), 5)
    return rule.replace("{UNTIL}", iso(to_instant(occ[-1], zone)).replace("-", "").replace(":", ""))


def main() -> None:
    cases: list[dict] = []
    for ti, (tpl, dt) in enumerate(TEMPLATES):
        for zone in ZONES:
            rule = fill_until(tpl, dt, zone)
            c = timed_case(f"t{ti:02d}-{zone}", rule, dt, zone, None)
            if c is not None:
                cases.append(c)
    for wi, (rule, dt, w0, w1) in enumerate(WINDOWED):
        for zone in ZONES:
            c = timed_case(f"w{wi:02d}-{zone}", rule, dt, zone, (w0, w1))
            if c is not None:
                cases.append(c)
    for di, (rule, dt) in enumerate(DATE_SERIES):
        cases.append(date_case(f"d{di:02d}", rule, dt))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "generator": "tools/golden/generate.py (python-dateutil + zoneinfo)",
        "tzdata": __import__("tzdata").IANA_VERSION,
        "cases": cases,
    }
    OUT.write_text(json.dumps(payload, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(cases)} cases to {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
