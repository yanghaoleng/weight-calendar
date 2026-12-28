"""Fixed, aggregate-only analytics for the existing WCal admin."""
from datetime import datetime, time, timedelta, timezone
from typing import Final

MIN_GROUP: Final = 10
WINDOW_DAYS: Final = 28
TREND_WEEKS: Final = 12
TIME_ZONE: Final = "Asia/Shanghai"
# The existing event store began after China's last DST transition (1991).
# Convert UTC events to Shanghai calendar days before measuring frequency/return.
DAY_SQL = "date(occurred_at, '+8 hours')"

WEIGHT = (("＜40", 40), ("40–＜50", 50), ("50–＜60", 60), ("60–＜70", 70),
          ("70–＜80", 80), ("80–＜100", 100), ("≥100", None))
HEIGHT = (("＜150", 150), ("150–＜160", 160), ("160–＜170", 170),
          ("170–＜180", 180), ("180–＜190", 190), ("≥190", None))
BMI = (("＜18", 18), ("18–＜22", 22), ("22–＜26", 26), ("26–＜30", 30), ("≥30", None))
FREQUENCY = (("1", 2), ("2–3", 4), ("4–7", 8), ("8–14", 15),
             ("15–21", 22), ("22–28", None))
STYLES = (
    ("theme", "配色", (("rose", "玫瑰红"), ("mint", "薄荷绿"), ("sky", "天空蓝"),
                      ("lilac", "淡紫"), ("peach", "蜜桃色")), "rose"),
    ("font_style", "字体", (("system", "系统"), ("serif", "衬线"), ("handwriting", "手写"),
                           ("humanist", "人文"), ("cute", "圆润"), ("light", "轻盈")), "system"),
    ("sound_enabled", "界面音效", ((1, "开启"), (0, "关闭")), 1),
)


def _small(n):
    return 0 < n < MIN_GROUP


def _safe_split(n, total):
    return total >= MIN_GROUP and not _small(n) and not _small(total - n)


def _bucket_sql(field, bounds):
    # This helper is called only with internal field names and fixed bin boundaries.
    limits = [limit for _, limit in bounds[:-1]]
    clause = "CASE " + " ".join(f"WHEN {field} < ? THEN {i}" for i, _ in enumerate(limits))
    return f"{clause} ELSE {len(bounds)-1} END", limits


def _joined_label(labels, lo, hi):
    first, last = labels[lo], labels[hi]
    if lo == hi:
        return first
    if first[0].isdigit() and last[-1].isdigit():
        lower, upper = first.split("–")[0], last.split("–")[-1]
        return f"≥{lower}" if last.startswith("≥") else f"{lower}–{upper}"
    if first.startswith("＜"):
        return "全部区间" if last.startswith("≥") else "＜" + last.split("＜")[-1]
    return f"{first} 至 {last}"


def _ordered(counts, labels, *, eligible=None, population=None):
    total = sum(counts) if eligible is None else eligible
    if not total:
        return {"status": "no_data"}
    if total < MIN_GROUP or (population is not None and not _safe_split(total, population)):
        return {"status": "protected"}
    # Adjacent buckets are rolled up, not returned separately. A short tail
    # (including empty intervals) is moved into the last publishable group.
    merged = []
    tracked = [i for i, n in enumerate(counts) if n]
    left, right, subtotal = tracked[0], tracked[-1], 0
    for i in range(left, right + 1):
        count = counts[i]
        if not subtotal and not count:
            left = i + 1
            continue
        subtotal += count
        if subtotal >= MIN_GROUP:
            merged.append([left, i, subtotal])
            left, subtotal = i + 1, 0
    if left <= right:
        merged[-1][1] = right
        merged[-1][2] += subtotal
    result = {
        "status": "ok",
        "sample": total,
        "bins": [
            {"label": _joined_label(labels, lo, hi), "count": n}
            for lo, hi, n in merged
        ],
    }
    if population is not None:
        result["coverage"] = {"observed": total, "eligibleAccounts": population}
    return result


def _style_distribution(values, keys, default):
    labels = dict(keys)
    values = {row[0]: row[1] for row in values}
    seen = []
    total = sum(values.values())
    if not total:
        return {"status": "no_data"}
    if total < MIN_GROUP:
        return {"status": "protected"}
    other = 0
    for key, n in values.items():
        if not n:
            continue
        if key not in labels or _small(n):
            other += n
        else:
            seen.append({"label": labels[key], "count": n, "kind": "default" if key == default else "nonDefault"})
    # Don't publish a tiny hidden complement alongside exact visible counts.
    if _small(other):
        pick = min(range(len(seen)), key=lambda index: seen[index]["count"])
        other += seen.pop(pick)["count"]
    if other:
        seen.append({"label": "其他／受保护类别", "count": other, "kind": "protectedGroup"})
    return {"status": "ok", "sample": total, "bins": seen}


def _utc_start(day, zone):
    return datetime.combine(day, time.min, zone).astimezone(timezone.utc).isoformat()


def _weight_trends(conn, today):
    """Fixed aggregate-only point sets. Weeks are in Shanghai local record dates."""
    monday = today - timedelta(days=today.weekday())
    calendar_start = monday - timedelta(weeks=TREND_WEEKS)
    # record_date is an app-local ISO calendar day, not the timestamp of entry.
    # Restrict to actual valid dates and the same finite range as the distribution.
    # SQL never gives callers per-user intermediate values.
    rows = conn.execute("""
        WITH valid AS MATERIALIZED (
            SELECT r.user_id, r.record_date, r.weight_grams
            FROM weight_records r JOIN users u ON u.id = r.user_id
            WHERE r.record_date < :today
              AND r.record_date >= '0001-01-01'
              AND date(r.record_date, '+0 days') = r.record_date
              AND typeof(r.weight_grams) IN ('integer', 'real')
              AND r.weight_grams BETWEEN 20000 AND 350000
        ), first_dates AS (
            SELECT user_id, MIN(record_date) AS first_day FROM valid GROUP BY user_id
        ), follow_up AS (
            SELECT v.user_id, v.record_date, v.weight_grams, b.weight_grams AS baseline, f.first_day,
                   CAST((julianday(v.record_date) - julianday(f.first_day)) / 7 AS INTEGER) AS week
            FROM first_dates f
            JOIN valid b ON b.user_id = f.user_id AND b.record_date = f.first_day
            JOIN valid v ON v.user_id = f.user_id
                       AND v.record_date >= date(f.first_day, '+7 days')
                       AND v.record_date < date(f.first_day, :follow_span)
        ), latest_follow AS (
            SELECT week, weight_grams, baseline,
                   ROW_NUMBER() OVER (PARTITION BY user_id, week ORDER BY record_date DESC) AS position
            FROM follow_up
            WHERE julianday(:today) - julianday(first_day) >= (week + 1) * 7
        ), calendar AS (
            SELECT user_id, record_date, weight_grams,
                   CAST((julianday(record_date) - julianday(:calendar_start)) / 7 AS INTEGER) AS week
            FROM valid WHERE record_date >= :calendar_start AND record_date < :monday
        ), latest_cal AS (
            SELECT week, weight_grams,
                   ROW_NUMBER() OVER (PARTITION BY user_id, week ORDER BY record_date DESC) AS position
            FROM calendar
        ), samples AS (
            SELECT 'relative' AS series, week, (weight_grams - baseline) * 100.0 / baseline AS amount
            FROM latest_follow WHERE position = 1
            UNION ALL
            SELECT 'calendar', week, weight_grams / 1000.0 FROM latest_cal WHERE position = 1
        ), ranks AS (
            SELECT series, week, amount,
                   ROW_NUMBER() OVER (PARTITION BY series, week ORDER BY amount) AS rank,
                   COUNT(*) OVER (PARTITION BY series, week) AS sample
            FROM samples
        )
        SELECT series, week, ROUND(AVG(amount), 1) AS median,
               (MAX(sample) / :minimum) * :minimum AS lower_sample
        FROM ranks
        WHERE sample >= :minimum AND rank IN ((sample + 1) / 2, (sample + 2) / 2)
        GROUP BY series, week
        """, {
            "today": today.isoformat(), "calendar_start": calendar_start.isoformat(),
            "monday": monday.isoformat(), "follow_span": f"+{(TREND_WEEKS + 1) * 7} days",
            "minimum": MIN_GROUP,
        })
    # Missing and small samples deliberately get the same response shape; counts
    # are published only as coarse bands, not as exact membership or totals.
    published = {
        (series, week): {"status": "ok", "median": median,
                         "sampleMin": lower, "sampleMax": lower + MIN_GROUP - 1}
        for series, week, median, lower in rows
    }

    def point(series, week):
        return published.get((series, week), {"status": "unavailable"})

    return {
        "relative": [{"week": i, **point("relative", i)} for i in range(1, TREND_WEEKS + 1)],
        "calendar": [
            {"start": (calendar_start + timedelta(weeks=i)).isoformat(),
             "end": (calendar_start + timedelta(weeks=i, days=6)).isoformat(),
             **point("calendar", i)} for i in range(TREND_WEEKS)
        ],
    }


def _page_visits(conn, today, zone, now):
    """Legacy visit-event totals. Only grouped PV and a guarded UV estimate leave SQL."""
    today_start = _utc_start(today, zone)
    rolling_start = (now - timedelta(days=7)).astimezone(timezone.utc).isoformat()
    end = _utc_start(today + timedelta(days=1), zone)
    daily = [
        {"date": day, "count": n}
        for day, n in conn.execute(
            f"""SELECT {DAY_SQL} AS day, COUNT(*)
                FROM access_events WHERE occurred_at < ?
                GROUP BY day HAVING day IS NOT NULL ORDER BY day""", (end,),
        )
    ]
    total = conn.execute("SELECT COUNT(*) FROM access_events").fetchone()[0]
    today_pv = conn.execute(
        "SELECT COUNT(*) FROM access_events WHERE occurred_at >= ?", (today_start,),
    ).fetchone()[0]
    seven_pv, seven_uv = conn.execute(
        "SELECT COUNT(*), COUNT(DISTINCT visitor_hash) FROM access_events WHERE occurred_at >= ?",
        (rolling_start,),
    ).fetchone()
    return {
        "total": total, "today": today_pv, "rolling7d": seven_pv,
        "rolling7dVisitorEstimate": (
            {"status": "ok", "count": seven_uv} if seven_uv >= MIN_GROUP
            else {"status": "unavailable"}
        ),
        "daily": daily,
    }


def _cloud_adoption(conn, start, today, zone):
    # A cloud account enables sync by design. There is no global device toggle
    # or success event, so report observed identity composition, not success.
    cloud, local = conn.execute("""
        WITH observed AS (
            SELECT e.user_id, e.local_client_id FROM behavior_events e
            WHERE e.event_type = 'page_view' AND e.page_key = 'calendar'
              AND e.occurred_at >= ? AND e.occurred_at < ?
        )
        SELECT (
            SELECT COUNT(DISTINCT u.id) FROM observed o JOIN users u ON u.id = o.user_id
            WHERE o.local_client_id IS NULL
        ), (
            SELECT COUNT(DISTINCT l.id) FROM observed o JOIN local_clients l ON l.id = o.local_client_id
            WHERE o.user_id = 0 AND NOT EXISTS (
                SELECT 1 FROM local_client_links link WHERE link.client_uid = l.client_uid
            )
        )
        """, (_utc_start(start, zone), _utc_start(today, zone))).fetchone()
    total = cloud + local
    if not total:
        return {"status": "no_data"}
    if not _safe_split(cloud, total):
        return {"status": "protected"}
    return {"status": "ok", "cloud": cloud, "known": total, "rate": round(100 * cloud / total, 1)}


# Only the fixed country-code and province vocabularies leave SQL, never raw
# free-text region, city, user agent, IP, visitor hash, or joined identity rows.
_PROVINCES = (
    ("北京", ("beijing", "beijing municipality", "北京", "北京市")),
    ("天津", ("tianjin", "tianjin municipality", "天津", "天津市")),
    ("河北", ("hebei", "hebei province", "河北", "河北省")),
    ("山西", ("shanxi", "shanxi province", "山西", "山西省")),
    ("内蒙古", ("inner mongolia", "inner mongolia autonomous region", "内蒙古", "内蒙古自治区")),
    ("辽宁", ("liaoning", "liaoning province", "辽宁", "辽宁省")),
    ("吉林", ("jilin", "jilin province", "吉林", "吉林省")),
    ("黑龙江", ("heilongjiang", "heilongjiang province", "黑龙江", "黑龙江省")),
    ("上海", ("shanghai", "shanghai municipality", "上海", "上海市")),
    ("江苏", ("jiangsu", "jiangsu province", "江苏", "江苏省")),
    ("浙江", ("zhejiang", "zhejiang province", "浙江", "浙江省")),
    ("安徽", ("anhui", "anhui province", "安徽", "安徽省")),
    ("福建", ("fujian", "fujian province", "福建", "福建省")),
    ("江西", ("jiangxi", "jiangxi province", "江西", "江西省")),
    ("山东", ("shandong", "shandong province", "山东", "山东省")),
    ("河南", ("henan", "henan province", "河南", "河南省")),
    ("湖北", ("hubei", "hubei province", "湖北", "湖北省")),
    ("湖南", ("hunan", "hunan province", "湖南", "湖南省")),
    ("广东", ("guangdong", "guangdong province", "广东", "广东省")),
    ("广西", ("guangxi", "guangxi zhuang autonomous region", "广西", "广西壮族自治区")),
    ("海南", ("hainan", "hainan province", "海南", "海南省")),
    ("重庆", ("chongqing", "chongqing municipality", "重庆", "重庆市")),
    ("四川", ("sichuan", "sichuan province", "四川", "四川省")),
    ("贵州", ("guizhou", "guizhou province", "贵州", "贵州省")),
    ("云南", ("yunnan", "yunnan province", "云南", "云南省")),
    ("西藏", ("tibet", "tibet autonomous region", "xizang", "西藏", "西藏自治区")),
    ("陕西", ("shaanxi", "shaanxi province", "陕西", "陕西省")),
    ("甘肃", ("gansu", "gansu province", "甘肃", "甘肃省")),
    ("青海", ("qinghai", "qinghai province", "青海", "青海省")),
    ("宁夏", ("ningxia", "ningxia hui autonomous region", "宁夏", "宁夏回族自治区")),
    ("新疆", ("xinjiang", "xinjiang uyghur autonomous region", "新疆", "新疆维吾尔自治区")),
)


def _protected_access_groups(rows):
    if not rows:
        return {"status": "no_data"}
    visible = sorted(
        [(key, visits) for key, visits, distinct in rows if distinct >= MIN_GROUP],
        key=lambda item: (-item[1], item[0]),
    )
    if not visible:
        return {"status": "protected"}
    hidden = sum(visits for _, visits, distinct in rows if distinct < MIN_GROUP)
    if hidden:
        # A visible donor guarantees the combined bin has at least MIN_GROUP
        # distinct access IDs, even if IDs overlap across the original bins.
        hidden += visible.pop()[1]
        visible.append(("__protected__", hidden))
    return {"status": "ok", "sample": sum(n for _, n in visible),
            "bins": [{"key": key, "count": n} for key, n in visible]}


def _traffic_breakdown(conn, start, today, zone):
    bounds = (_utc_start(start, zone), _utc_start(today, zone))
    phones = """
        CASE
         WHEN instr(lower(user_agent), 'windows phone') > 0 THEN '__unknown__'
         WHEN instr(lower(user_agent), 'iphone') > 0 THEN 'iphone'
         WHEN instr(lower(user_agent), 'android') > 0
            AND instr(lower(user_agent), 'mobile') > 0 THEN 'android'
         ELSE '__unknown__'
        END
    """
    country = """CASE WHEN country_code GLOB '[A-Z][A-Z]'
           AND country_code NOT IN ('XX', 'ZZ') THEN country_code ELSE '__unknown__' END"""
    province_cases, values = [], []
    for label, aliases in _PROVINCES:
        province_cases.append(f"WHEN lower(trim(region)) IN ({','.join('?' for _ in aliases)}) THEN ?")
        values.extend([*aliases, label])
    province = f"CASE {' '.join(province_cases)} ELSE '__unknown__' END"

    def groups(klass, args=(), china_only=False):
        only = " AND country_code = 'CN'" if china_only else ""
        return _protected_access_groups(conn.execute(f"""
            SELECT {klass} AS category, COUNT(*), COUNT(DISTINCT visitor_hash)
            FROM access_events WHERE occurred_at >= ? AND occurred_at < ? {only}
            GROUP BY category
            """, (*args, *bounds)).fetchall())

    return {
        "start": start.isoformat(), "end": (today - timedelta(days=1)).isoformat(),
        "phones": groups(phones), "country": groups(country), "province": groups(province, values, True),
    }


AI_FREQUENCY = ("1", "2–3", "4–7", "≥8")


def _ai_analytics(conn, today):
    # Report evidence counts presence of a saved result / timestamp only,
    # never selects report content. Local client and cloud account are
    # distinct observable identities; linked local clients are excluded.
    registered, preserved = conn.execute("""
        SELECT COUNT(*), COALESCE(SUM(ai_report_generated_at IS NOT NULL),0) FROM users
    """).fetchone()
    observed, observed_preserved = conn.execute("""
        SELECT COUNT(*), COALESCE(SUM(ai_report_generated_at IS NOT NULL),0)
        FROM users u WHERE EXISTS (SELECT 1 FROM behavior_events e
          WHERE e.user_id=u.id AND e.event_type='page_view' AND e.page_key='calendar')
    """).fetchone()
    local, local_preserved = conn.execute("""
        SELECT COUNT(*), COALESCE(SUM(ai_report_json IS NOT NULL),0)
        FROM local_clients l WHERE NOT EXISTS
          (SELECT 1 FROM local_client_links x WHERE x.client_uid=l.client_uid)
    """).fetchone()
    def adoption(n, total):
        if not total: return {"status": "no_data"}
        if not _safe_split(n,total): return {"status": "protected"}
        return {"status": "ok", "total": total, "withReport": n, "rate": round(100*n/total,1)}

    def activity(table, field, start, end):
        # Called only with fixed internal names, without user-supplied SQL.
        count, times = conn.execute(f"""
            SELECT COUNT(DISTINCT subject_hash), COALESCE(SUM({field}),0)
            FROM {table} WHERE usage_day BETWEEN ? AND ?
        """, (start,end)).fetchone()
        if not count: return {"status":"no_data"}
        if count < MIN_GROUP: return {"status":"protected"}
        return {"status":"ok","subjects":count,"times":times,"average":round(times/count,2)}

    def distribution(table, field, start, end):
        counts=[0]*4
        for bucket, n in conn.execute(f"""
            SELECT CASE WHEN n=1 THEN 0 WHEN n<=3 THEN 1 WHEN n<=7 THEN 2 ELSE 3 END, COUNT(*)
            FROM (SELECT SUM({field}) n FROM {table} WHERE usage_day BETWEEN ? AND ? GROUP BY subject_hash)
            GROUP BY 1
        """,(start,end)):
            counts[bucket]=n
        return _ordered(counts,AI_FREQUENCY)
    end=today.isoformat()
    start7=(today-timedelta(days=6)).isoformat()
    start30=(today-timedelta(days=29)).isoformat()
    first,last = conn.execute("SELECT MIN(usage_day),MAX(usage_day) FROM ai_daily_usage WHERE usage_day <= ?", (end,)).fetchone()
    retained={"status":"no_data"}
    if first:
        retained=activity("ai_daily_usage","request_count",first,end)
    attempts={
        "first":first,"last":last,"retained":retained,
        "sevenDays":activity("ai_daily_usage","request_count",start7,end),
        "thirtyDays":activity("ai_daily_usage","request_count",start30,end),
        "distribution":distribution("ai_daily_usage","request_count",start30,end),
    }
    row=conn.execute("SELECT started_at FROM ai_success_meta WHERE id=1").fetchone()
    since=conn.execute("SELECT date(started_at,'+8 hours') FROM ai_success_meta WHERE id=1").fetchone()
    started=since[0] if since else None
    success={"startedAt":row[0] if row else None,"startedDay":started}
    for key, start in (("sevenDays",start7),("thirtyDays",start30)):
        success[key]=activity("ai_success_subject_daily","success_count",start,end)
        success[key]["partial"]=not started or started >= start
    success["distribution"]=distribution("ai_success_subject_daily","success_count",start30,end)
    completed=conn.execute("SELECT COALESCE(SUM(success_count),0) FROM ai_success_daily WHERE usage_day <= ?", (end,)).fetchone()[0]
    recentSubjects=conn.execute("SELECT COUNT(DISTINCT subject_hash) FROM ai_success_subject_daily WHERE usage_day <= ?",(end,)).fetchone()[0]
    success["total"]={"status":"ok","times":completed} if recentSubjects>=MIN_GROUP else {"status":"protected" if completed else "no_data"}
    return {"accounts":adoption(preserved,registered), "observedAccounts":adoption(observed_preserved,observed),
            "localClients":adoption(local_preserved,local), "allKnown":adoption(preserved+local_preserved,registered+local),
            "attempts":attempts,"success":success}


def _passcode_habits(conn):
    # Only the anonymous aggregate row is queried. No credentials or accounts
    # are touched, and each marginal split is withheld if either category is
    # below five (including true zero).
    row = conn.execute("""SELECT started_day,length4,length6,date_compatible,non_date
                          FROM passcode_habits WHERE id=1""").fetchone()
    minimum = 5
    def split(a, b, labels):
        if a+b == 0: return {"status":"no_data"}
        if min(a,b) < minimum: return {"status":"protected"}
        return {"status":"ok", "sample":a+b,
                "bins":[{"label":labels[0],"count":a}, {"label":labels[1],"count":b}]}
    # The v1 credential envelope uses 1 version byte + 16-byte random nonce
    # + N ASCII bytes of ciphertext (no padding) + 32-byte authentication tag.
    # Base64 URL encoding makes 4 digits 72 characters, 6 digits 76 characters.
    # SQL counts string lengths only, never outputs, decrypts, verifies or
    # reads individual ciphertexts, and cannot recover date shape.
    total,hist4,hist6=conn.execute("""
        SELECT COUNT(*), COALESCE(SUM(length(passcode_ciphertext)=72),0),
            COALESCE(SUM(length(passcode_ciphertext)=76),0) FROM users
    """).fetchone()
    historical=split(hist4,hist6,("4 位","6 位"))
    unknown=total-hist4-hist6
    if historical["status"]=="ok" and unknown in range(1,minimum):
        # Do not disclose a tiny residual by subtracting known counts.
        historical={"status":"protected"}
    if historical["status"]=="ok":
        historical["coverage"]={"known":hist4+hist6,"total":total}
    if row is None:
        return {"startedDay":None,"minimumGroup":minimum,"length":{"status":"no_data"},
                "dateShape":{"status":"no_data"},"currentLength":historical}
    start,l4,l6,dated,other=row
    return {"startedDay":start,"minimumGroup":minimum,
            "length":split(l4,l6,("4 位","6 位")),
            "dateShape":split(dated,other,("日期类","非日期类")),
            "currentLength":historical}


def aggregate_overview(conn, today, zone, *, now=None):
    """Reads only frozen, fixed-shape aggregate queries. No identifiers leave SQL."""
    if zone.key != TIME_ZONE:
        raise ValueError("Unexpected analytics time zone")
    population = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    weight_case, weight_args = _bucket_sql("weight", WEIGHT)
    height_case, height_args = _bucket_sql("height", HEIGHT)
    bmi_case, bmi_args = _bucket_sql("bmi", BMI)
    measures = conn.execute(f"""
        WITH latest AS (
            SELECT user_id, MAX(record_date) AS last_record_date
            FROM weight_records
            WHERE record_date <= ? AND weight_grams BETWEEN 20000 AND 350000
            GROUP BY user_id
        ), measured AS (
            SELECT r.weight_grams / 1000.0 AS weight,
                CASE WHEN u.height_cm BETWEEN 120 AND 230 THEN u.height_cm END AS height
            FROM users u LEFT JOIN latest l ON l.user_id = u.id
            LEFT JOIN weight_records r ON l.user_id = r.user_id AND l.last_record_date = r.record_date
        ), paired AS (
            SELECT weight, height, weight * 10000.0 / (height * height) AS bmi FROM measured
        )
        SELECT 'weight', {weight_case} AS bucket, COUNT(*) FROM paired WHERE weight IS NOT NULL GROUP BY bucket
        UNION ALL
        SELECT 'height', {height_case} AS bucket, COUNT(*) FROM paired WHERE height IS NOT NULL GROUP BY bucket
        UNION ALL
        SELECT 'bmi', {bmi_case} AS bucket, COUNT(*) FROM paired WHERE bmi IS NOT NULL GROUP BY bucket
        """, [today.isoformat(), *weight_args, *height_args, *bmi_args]).fetchall()
    counts = {name: [0] * len(spec) for name, spec in (("weight", WEIGHT), ("height", HEIGHT), ("bmi", BMI))}
    for metric, bucket, count in measures:
        counts[metric][bucket] = count
    body = {
        metric: _ordered(counts[metric], [label for label, _ in spec], population=population)
        for metric, spec in (("weight", WEIGHT), ("height", HEIGHT), ("bmi", BMI))
    }

    start = today - timedelta(days=WINDOW_DAYS)
    freq_case, freq_args = _bucket_sql("active_days", FREQUENCY)
    frequency_counts = [0] * len(FREQUENCY)
    for bucket, n in conn.execute(f"""
        WITH activity AS (
            SELECT e.user_id, COUNT(DISTINCT {DAY_SQL}) AS active_days
            FROM behavior_events e JOIN users u ON e.user_id = u.id
            WHERE e.event_type = 'page_view' AND e.page_key = 'calendar'
              AND e.occurred_at >= ? AND e.occurred_at < ?
            GROUP BY e.user_id
        )
        SELECT {freq_case} AS bucket, COUNT(*) FROM activity WHERE active_days > 0 GROUP BY bucket
        """, [_utc_start(start, zone), _utc_start(today, zone), *freq_args]):
        frequency_counts[bucket] = n
    frequency = _ordered(frequency_counts, [label for label, _ in FREQUENCY])

    cohort_end = today - timedelta(days=7)
    cohort_start = cohort_end - timedelta(days=WINDOW_DAYS)
    total, d1, d7 = conn.execute(f"""
        WITH first_open AS (
            SELECT e.user_id, date(MIN(e.occurred_at), '+8 hours') AS first_day
            FROM behavior_events e JOIN users u ON e.user_id = u.id
            WHERE e.event_type = 'page_view' AND e.page_key = 'calendar' AND e.occurred_at < ?
            GROUP BY e.user_id
        ), cohort AS (
            SELECT user_id, first_day FROM first_open WHERE first_day >= ? AND first_day < ?
        ), seen_days AS (
            SELECT e.user_id, {DAY_SQL} AS event_day
            FROM behavior_events e JOIN cohort c ON e.user_id = c.user_id
            WHERE e.event_type = 'page_view' AND e.page_key = 'calendar'
              AND e.occurred_at >= ? AND e.occurred_at < ?
            GROUP BY e.user_id, event_day
        )
        SELECT COUNT(*),
          COALESCE(SUM(EXISTS (SELECT 1 FROM seen_days s WHERE s.user_id = c.user_id
                            AND s.event_day = date(c.first_day, '+1 day'))), 0),
          COALESCE(SUM(EXISTS (SELECT 1 FROM seen_days s WHERE s.user_id = c.user_id
                            AND s.event_day = date(c.first_day, '+7 days'))), 0)
        FROM cohort c
        """, [_utc_start(today, zone), cohort_start.isoformat(), cohort_end.isoformat(),
                _utc_start(cohort_start, zone), _utc_start(today, zone)]).fetchone()
    def rate(n):
        if not total:
            return {"status": "no_data"}
        if not _safe_split(n, total):
            return {"status": "protected"}
        return {"status": "ok", "returned": n, "eligible": total, "rate": round(n * 100 / total, 1)}

    styles = {}
    for field, title, labels, default in STYLES:
        values = conn.execute(f"SELECT {field}, COUNT(*) FROM users GROUP BY {field}").fetchall()
        styles[field] = {"title": title, **_style_distribution(values, labels, default)}
    return {
        "asOf": today.isoformat(),
        "timeZone": TIME_ZONE,
        "minimumGroup": MIN_GROUP,
        "aiAnalytics": _ai_analytics(conn,today),
        "passcodeHabits": _passcode_habits(conn),
        "body": body,
        "weightTrends": _weight_trends(conn, today),
        "pageVisits": _page_visits(conn, today, zone, now or datetime.now(timezone.utc)),
        "cloudAdoption": _cloud_adoption(conn, start, today, zone),
        "trafficBreakdown": _traffic_breakdown(conn, start, today, zone),
        "frequency": {"start": start.isoformat(), "end": (today - timedelta(days=1)).isoformat(), **frequency},
        "retention": {
            "cohortStart": cohort_start.isoformat(),
            "cohortEnd": (cohort_end - timedelta(days=1)).isoformat(),
            "day1": rate(d1), "day7": rate(d7),
        },
        "styles": styles,
    }
