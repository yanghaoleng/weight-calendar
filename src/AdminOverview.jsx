import React, { useState } from "react";
import ChartScrubber from "./ChartScrubber.jsx";

const count = new Intl.NumberFormat("zh-CN");
const kindLabel = {
  default: "默认值 · 不知道是否手选",
  nonDefault: "已保存的非默认值",
  protectedGroup: "合并展示",
};

function Bars({ data, suffix = "", unit = "人" }) {
  if (!data || data.status === "no_data") return <p className="overview-empty">暂无符合统计口径的数据。</p>;
  if (data.status !== "ok") return <p className="overview-empty">样本或补集不足，暂不展示。</p>;
  return <>
    <p className="overview-sample">{data.coverage
      ? <>覆盖 <strong>{count.format(data.coverage.observed)}</strong> / {count.format(data.coverage.eligibleAccounts)} 个现存注册账户</>
      : <>统计 <strong>{count.format(data.sample)}</strong> {unit}</>}</p>
    <ul className="overview-bars">
      {data.bins.map(({ label, count: n, kind }) => {
        const percent = Math.round(n / data.sample * 1000) / 10;
        return (
          <li key={label}>
            <div className="overview-bar-label"><span>{label}{suffix && <> {suffix}</>}
              {kind && <small>{kindLabel[kind]}</small>}
            </span><strong>{count.format(n)} {unit} <small>{percent}%</small></strong></div>
            <meter min="0" max={data.sample} value={n} aria-label={`${label}：${n} ${unit}，占 ${percent}%`} />
          </li>
        );
      })}
    </ul>
  </>;
}

function RetentionCard({ name, day, value }) {
  return (
    <article className="overview-rate">
      <h3>{name}<small>{day}</small></h3>
      {value.status === "ok"
        ? <><strong>{value.rate}%</strong><p>{count.format(value.returned)} / {count.format(value.eligible)} 人重新打开日历</p></>
        : <p className="overview-empty">{value.status === "no_data" ? "暂无成熟队列" : "样本或补集不足，暂不展示"}</p>}
    </article>
  );
}

const trendNumber = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pointVisible = p => p?.status === "ok" && Number.isFinite(p.median);
const pointPeriod = p => p.week
  ? `第 ${p.week} 周（第 ${p.week * 7}–${p.week * 7 + 6} 天）`
  : `${p.start} – ${p.end}`;

function TrendCard({ title, note, points, relative = false }) {
  const values = points.filter(pointVisible).map(p => p.median);
  const last = [...points].reverse().find(pointVisible);
  const magnitude = v => `${relative && v > 0 ? "+" : ""}${trendNumber.format(v === 0 ? 0 : v)}${relative ? "%" : " kg"}`;
  const sample = p => `${count.format(p.sampleMin)}–${count.format(p.sampleMax)} 人`;
  const min = Math.min(...values, ...(relative ? [0] : [])), max = Math.max(...values, ...(relative ? [0] : []));
  const pad = Math.max(relative ? 0.1 : 0.5, (max - min) * .14);
  const lo = min - pad, hi = max + pad;
  const x = i => 9 + i * (310 / Math.max(1, points.length - 1));
  const y = v => 11 + (hi - v) / (hi - lo) * 70;
  const plotPoints = points.map((p, i) => pointVisible(p)
    ? { x: x(i), y: y(p.median), label: pointPeriod(p), value: magnitude(p.median), detail: sample(p) }
    : { x: x(i), y: null, label: pointPeriod(p) });
  return <article className="overview-trend">
    <h3>{title}</h3>
    <p>{note}</p>
    {last ? <>
      <div className="overview-trend-latest">
        <strong>{magnitude(last.median)}</strong>
        <span>最近可显示：{pointPeriod(last)} · {sample(last)}</span>
      </div>
      <ChartScrubber className="overview-trend-plot" label={title + "折线图"}
        width={328} height={91} plotTop={11} plotBottom={81} points={plotPoints}>
        {[20, 45, 70].map(row => <line key={row} x1="9" x2="319" y1={row} y2={row} className="overview-trend-grid" />)}
        {relative && <line x1="9" x2="319" y1={y(0)} y2={y(0)} className="overview-trend-zero" />}
        {points.map((p, i) => pointVisible(p) && <React.Fragment key={pointPeriod(p)}>
          {i > 0 && pointVisible(points[i - 1]) &&
            <line x1={x(i - 1)} x2={x(i)} y1={y(points[i - 1].median)} y2={y(p.median)} className="overview-trend-line" />}
          <circle cx={x(i)} cy={y(p.median)} r="3" className="overview-trend-mark" />
        </React.Fragment>)}
      </ChartScrubber>
      <div className="overview-trend-axis">
        <span>{relative ? "第 1 周" : points[0].start}</span>
        {relative && <span>虚线：0%</span>}
        <span>{relative ? `第 ${points.length} 周` : points[points.length - 1].end}</span>
      </div>
      <details className="overview-trend-details">
        <summary>查看每周中位数与样本</summary>
        <table aria-label={title}>
          <thead><tr><th scope="col">周</th><th scope="col">中位数</th><th scope="col">样本</th></tr></thead>
          <tbody>{points.map(p => <tr key={pointPeriod(p)}>
            <th scope="row">{pointPeriod(p)}</th>
            {pointVisible(p) ? <><td>{magnitude(p.median)}</td><td>{sample(p)}</td></> : <td colSpan="2">未显示</td>}
          </tr>)}</tbody>
        </table>
      </details>
    </> : <p className="overview-empty">暂无达到展示门槛的周。</p>}
  </article>;
}

const visitRanges = [
  ["7", "最近 7 天"],
  ["30", "最近 30 天"],
  ["all", "有史以来"],
];
const dateOffset = (date, offset) => {
  const ms = Date.parse(`${date}T00:00:00Z`) + offset * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
};

function PageVisits({ data, today }) {
  const [range, setRange] = useState("7");
  const [showTable, setTable] = useState(false);
  const known = new Map(data.daily.map(p => [p.date, p.count]));
  const firstDay = range === "all" ? data.daily[0]?.date : dateOffset(today, 1 - Number(range));
  const size = firstDay ? Math.round((Date.parse(today) - Date.parse(firstDay)) / 86400000) + 1 : 0;
  const daily = Array.from({ length: Math.max(0, size) }, (_, i) => {
    const date = dateOffset(firstDay, i);
    return { date, count: known.get(date) ?? 0 };
  });
  const maxPV = daily.reduce((largest, p) => Math.max(largest, p.count), 0);
  const top = Math.max(4, Math.ceil(maxPV * 1.15 / 4) * 4);
  const x = i => daily.length === 1 ? 180 : 28 + i * (306 / Math.max(1, daily.length - 1));
  const y = n => 75 - 63 * (n / top);
  const estimate = data.rolling7dVisitorEstimate;
  const plotPoints = daily.map((p, i) => ({
    x: x(i), y: y(p.count), label: p.date, value: count.format(p.count) + " 次",
  }));
  return <article className="overview-trend overview-pv">
    <h3>页面访问量 <small>PV</small></h3>
    <p>沿用旧访问记录口径：每条访问都计一次，包括未登录访问。同一人重复打开也计数，不等于打开日历的注册人数。</p>
    <dl className="overview-pv-metrics">
      <div><dt>今日 PV</dt><dd>{count.format(data.today)}</dd></div>
      <div><dt>滚动 7 天 PV</dt><dd>{count.format(data.rolling7d)}</dd></div>
      <div><dt>累计 PV</dt><dd>{count.format(data.total)}</dd></div>
      <div><dt>滚动 7 天估计访客</dt><dd>{estimate.status === "ok" ? count.format(estimate.count) : "未显示"}</dd></div>
    </dl>
    <p>滚动 7 天是最近 168 小时。估计访客沿用按 IP 去重的口径，并非实际人数；不足 10 不显示。</p>
    <div className="overview-pv-ranges" role="group" aria-label="访问统计时间范围">
      {visitRanges.map(([key,label]) => <button key={key} type="button" className="admin-secondary"
        aria-pressed={key === range} onClick={() => setRange(key)}>{label}</button>)}
    </div>
    {daily.length ? <>
      <ChartScrubber key={range + firstDay} label="每日页面访问量折线图"
        className="overview-trend-plot overview-pv-plot" width={344} height={86}
        plotTop={12} plotBottom={75} points={plotPoints}>
        {[0, top/2, top].map(n => <g key={n}>
          <line x1="28" x2="334" y1={y(n)} y2={y(n)} className="overview-trend-grid" />
          <text x="24" y={y(n)+2} textAnchor="end">{count.format(n)}</text>
        </g>)}
        {daily.length > 1 && <polyline fill="none" points={daily.map((p,i) => `${x(i)},${y(p.count)}`).join(" ")} className="overview-trend-line" />}
        {(daily.length <= 31 ? daily : []).map((p,i) => <circle key={p.date} className="overview-trend-mark" cx={x(i)} cy={y(p.count)} r={daily.length > 7 ? 2 : 3} />)}
      </ChartScrubber>
      <div className="overview-trend-axis"><span>{firstDay}</span><span>{today}（今日未结束）</span></div>
      <details className="overview-trend-details" onToggle={e => setTable(e.currentTarget.open)}>
        <summary>查看每日访问量</summary>
        {showTable && <table aria-label="每日访问量明细">
          <thead><tr><th scope="col">北京时间</th><th scope="col">访问量</th></tr></thead>
          <tbody>{[...daily].reverse().map(p => <tr key={p.date}><th scope="row">{p.date}</th><td>{count.format(p.count)} 次</td></tr>)}</tbody>
        </table>}
      </details>
    </> : <p className="overview-empty">暂无访问记录。</p>}
  </article>;
}

const countryNames = typeof Intl.DisplayNames === "function"
  ? new Intl.DisplayNames(["zh-CN"], { type: "region" })
  : null;
const trafficLabel = (key, kind) => {
  if (key === "__protected__") return "合并类别";
  if (key === "__unknown__") return kind === "phones" ? "其他设备／未识别" : "未知地区";
  if (kind === "phones") return { iphone: "iPhone", android: "Android 手机" }[key];
  if (kind === "country") return countryNames?.of(key) || key;
  return key;
};

function AccessMix({ data, type }) {
  const events = data.status === "ok";
  if (!events) return <p className="overview-empty">{data.status === "no_data" ? "这段时间暂无可统计的访问。" : "访问标识不足，暂不展示。"}</p>;
  return <>
    <p className="overview-sample">统计 <strong>{count.format(data.sample)}</strong> 次访问</p>
    <ul className="overview-bars">
      {data.bins.map(({ key, count: n }) => {
        const label = trafficLabel(key,type);
        const percent = Math.round(n / data.sample * 1000) / 10;
        return <li key={key}>
          <div className="overview-bar-label"><span>{label}</span><strong>{count.format(n)} 次 <small>{percent}%</small></strong></div>
          <meter min="0" max={data.sample} value={n} aria-label={`${label}：${n} 次访问，占 ${percent}%`} />
        </li>;
      })}
    </ul>
  </>;
}

function CloudAdoption({ data }) {
  return <article>
    <h3>云同步 <small>使用情况</small></h3>
    <p>登录云账户即进入云同步模式，但全体用户的开启比例和同步成功率均未采集。</p>
    {data.status === "ok" ? <>
      <div className="overview-trend-latest">
        <strong>{data.rate}%</strong>
        <span>可识别的日历使用身份中，{count.format(data.cloud)} / {count.format(data.known)} 为云账户</span>
      </div>
    </> : <p className="overview-empty">{data.status === "no_data" ? "暂无可识别的日历使用身份。" : "可识别样本或补集不足，暂不展示占比。"}</p>}
    <p>与使用频率同一日期范围。分母为曾打开日历的云账户与仅本地设备，不含未识别身份；设备不等于人数。本地记录与云账户合并后，按现在的云账户归属统计。</p>
  </article>;
}

function AiReportAdoption({ title, data, note }) {
  return <article className="overview-rate ai-adoption-rate"><h3>{title}</h3>
    {data?.status === "ok" ? <>
      <strong>{data.rate}%</strong>
      <p>{count.format(data.withReport)} / {count.format(data.total)} 个身份留有报告</p>
      <meter min="0" max={data.total} value={data.withReport} aria-label={`${title}：${data.rate}%`} />
    </> : <p className="overview-empty">{data?.status === "protected" ? "样本或补集不足" : "暂无记录"}</p>}
    <p>{note}</p>
  </article>;
}
function AiActivityPeriod({ title, value }) {
  return <div className="ai-activity-period"><h4>{title}{value?.partial && <small> · 部分覆盖</small>}</h4>
    {value?.status === "ok" ? <>
      <strong>{count.format(value.times)} <small>次</small></strong>
      <p>{count.format(value.subjects)} 个请求身份 · 平均 {value.average.toFixed(2)} 次</p>
    </> : <p className="overview-empty">{value?.status === "protected" ? "样本不足，暂不展示" : "覆盖期间暂无记录"}</p>}
  </div>;
}
function AiAnalytics({ data }) {
  const {attempts, success}=data;
  return <section id="overview-ai" className="admin-section overview-section" aria-labelledby="ai-heading">
    <div className="admin-section-title"><h2 id="ai-heading">AI 分析</h2><span>报告覆盖与实际请求频次</span></div>
    <p>报告留存表示至少保留了一份 AI 报告，不代表完整的历史成功次数。云端账户与未关联本地客户端分别统计，身份数不等于自然人数。</p>
    <div className="overview-grid overview-ai-adoption">
      <AiReportAdoption title="可识别身份覆盖" data={data.allKnown} note="现存注册账户＋未关联本地客户端" />
      <AiReportAdoption title="注册账户覆盖" data={data.accounts} note={data.observedAccounts?.status === "ok" ? `有日历打开记录的 ${count.format(data.observedAccounts.total)} 个注册账户中，${count.format(data.observedAccounts.withReport)} 个留有报告。` : "注册账户有报告生成时间即计入"} />
      <AiReportAdoption title="本地客户端覆盖" data={data.localClients} note="未绑定云账户的客户端有保存报告即计入" />
    </div>
    <div className="overview-grid overview-usage overview-ai-activity">
      <article><h3>历史请求频次 <small>含失败及重试</small></h3>
        <p>配额占用发生在调用模型之前，不等同于成功次数。保留约 40 日，最早现存记录 {attempts.first || "暂无"}，包含今日未结束部分。</p>
        <div className="ai-period-grid"><AiActivityPeriod title="保留期合计" value={attempts.retained}/><AiActivityPeriod title="近 7 日" value={attempts.sevenDays}/><AiActivityPeriod title="近 30 日" value={attempts.thirtyDays}/></div>
        <h4 className="ai-frequency-title">近 30 日请求次数分布</h4><Bars data={attempts.distribution} suffix="次" unit="个身份" />
      </article>
      <article><h3>成功分析频次 <small>新统计</small></h3>
        <p>从 {success.startedDay || "启用统计后"} 起记录真实完成的接口响应，不重复计算报告打开、缓存和同步；成功重试生成新报告时计一次。过去次数未知，不计作零。</p>
        <div className="ai-success-total"><span>自启用以来成功次数</span><strong>{success.total?.status==="ok"?count.format(success.total.times):success.total?.status==="protected"?"样本不足":"暂无完成记录"}</strong></div>
        <div className="ai-period-grid"><AiActivityPeriod title="近 7 日" value={success.sevenDays}/><AiActivityPeriod title="近 30 日" value={success.thirtyDays}/></div>
        <h4 className="ai-frequency-title">近 30 日成功次数分布</h4><Bars data={success.distribution} suffix="次" unit="个身份" />
      </article>
    </div>
    <p className="overview-trend-privacy">按北京时间；请求身份为匿名请求标识，跨设备或本地转云端可能重复。过小样本合并或隐藏。看板不读取报告正文。</p>
  </section>;
}
function PasswordHabits({ data }) {
  const guidance = value => value.status === "protected"
    ? "任一类别不足 5 次，比例暂不展示。"
    : "新统计待积累，历史未回溯。";
  return <section id="overview-password-habits" className="admin-section overview-section" aria-labelledby="password-habits-heading">
    <div className="admin-section-title"><h2 id="password-habits-heading">密码习惯</h2><span>新设统计 · {data.startedDay || "待启用"} 起</span></div>
    <p>现存账户位数仅估算当前分布；新增统计仅计算注册或实际修改密码成功的设置次数，不是用户人数，不含登录、失败、后台管理密码和重复设置。历史日期形态不回溯。</p>
    <div className="overview-grid">
      <article><h3>现存注册账户位数</h3><p>仅按现有加密封装的固定长度估算，不解密、不包含本地匿名客户端，不代表过去的设置次数。</p>
        {data.currentLength?.status==="ok"?<><p className="overview-sample">已识别 {count.format(data.currentLength.coverage.known)} / {count.format(data.currentLength.coverage.total)} 个现存注册账户</p><Bars data={data.currentLength} unit="个账户"/></>:<p className="overview-empty">{data.currentLength?.status === "protected" ? "样本或补集不足，暂不展示。" : "暂无可识别的封装长度。"}</p>}
      </article>
      <article><h3>新设密码位数</h3><p>四位数与六位数各占多少。</p>
        {data.length.status==="ok"?<Bars data={data.length} unit="次"/>:<p className="overview-empty">{guidance(data.length)}</p>}
      </article>
      <article><h3>日期形态</h3><p>四位兼容月日、两位年份＋月份；六位兼容四位年份＋月份、两位年份＋月日。年份按 1900–2099 的可能范围校验公历，存在多个匹配仅计一次。日期形态不等于生日。</p>
        {data.dateShape.status==="ok"?<Bars data={data.dateShape} unit="次"/>:<p className="overview-empty">{guidance(data.dateShape)}</p>}
      </article>
    </div>
    <p className="overview-trend-privacy">新设密码两组数据仅保存分开累加的匿名总量，不记录原密码、用户标识、单次日期或交叉分类。任一类别不足 {data.minimumGroup} 次时隐藏整组比例。</p>
  </section>;
}
export default function AdminOverview({ data, error }) {
  return (
    <>
      {error && <p role="alert" className="overview-empty overview-context">{error}</p>}
      {!data && <p className="overview-empty overview-context">正在读取用户概览。</p>}
      {data && <>
        <p className="overview-context">身体与留存指标基于现存注册账户。页面访问量、设备与地区基于访问记录，云同步卡片另有标注。日期按北京时间，不显示个人资料。</p>
        <section id="overview-body" className="admin-section overview-section" aria-labelledby="body-heading">
          <div className="admin-section-title"><h2 id="body-heading">身体数据</h2><span>截至 {data.asOf}</span></div>
          <p>体重取每人截至统计日最新一笔有效日志（20–350 kg）；身高取档案已保存值（120–230 cm），不补默认值。BMI 仅用同一账户中这两项都存在的记录计算，数值区间不作健康判断。</p>
          <div className="overview-grid">
            <article><h3>体重分布 <small>kg</small></h3><Bars data={data.body.weight} /></article>
            <article><h3>身高分布 <small>cm</small></h3><Bars data={data.body.height} /></article>
            <article><h3>BMI 分布 <small>kg/m²</small></h3><Bars data={data.body.bmi} /></article>
          </div>
        </section>

        {data.weightTrends && <section id="overview-trends" className="admin-section overview-section" aria-labelledby="trends-heading">
          <div className="admin-section-title"><h2 id="trends-heading">体重趋势</h2><span>按周聚合</span></div>
          <p>只统计同步到服务器的有效体重日志（20–350 kg）。补录会改变首条日志日期；它不等于注册或使用产品的日期。未记录的周不沿用旧值。</p>
          <div className="overview-grid overview-usage">
            <TrendCard title="从首条记录起的体重变化率" points={data.weightTrends.relative} relative
              note="每周取每人最后一笔有效体重，先和自己的首笔比，再对变化率取中位数。第 1 周是首笔后第 7–13 天，只纳入走完对应周的人。各周记录人群会变，持续记录者不一定代表所有用户。" />
            <TrendCard title="每个自然周的体重中位数" points={data.weightTrends.calendar}
              note="最近 12 个完整自然周（北京时间周一至周日），每人每周只计最后一笔有效体重。人群随周变化，不能当作同一批人的增减。" />
          </div>
          <p className="overview-trend-privacy">少于 {data.minimumGroup} 人或无记录的点不显示，也不跨缺口连线；人数以区间展示。</p>
        </section>}

        <section id="overview-usage" className="admin-section overview-section" aria-labelledby="usage-heading">
          <div className="admin-section-title"><h2 id="usage-heading">使用与留存</h2><span>日历打开记录</span></div>
          {data.pageVisits && <div className="overview-grid overview-pv-grid"><PageVisits data={data.pageVisits} today={data.asOf} /></div>}
          <div className="overview-grid overview-usage overview-adoption">
            <article><h3>使用频率</h3><p>{data.frequency.start} – {data.frequency.end}：只统计至少打开过一次日历的注册账户；一天内多次打开只计一天。</p>
              <Bars data={data.frequency} suffix="天" />
            </article>
            <article><h3>打开日历后的回访</h3><p>首次可观测到打开：{data.retention.cohortStart} – {data.retention.cohortEnd}。两项使用同一个已完整走过 7 天的队列；缺失的埋点不计，首次可观测不等于首次注册。</p>
              <div className="overview-rates">
                <RetentionCard name="次日留存" day="第 1 日" value={data.retention.day1} />
                <RetentionCard name="第 7 日留存" day="不是一周内任意一天" value={data.retention.day7} />
              </div>
            </article>
            {data.cloudAdoption && <CloudAdoption data={data.cloudAdoption} />}
          </div>
        </section>

        {data.aiAnalytics && <AiAnalytics data={data.aiAnalytics} />}
        {data.passcodeHabits && <PasswordHabits data={data.passcodeHabits} />}

        {data.trafficBreakdown && <section id="overview-traffic" className="admin-section overview-section" aria-labelledby="traffic-heading">
          <div className="admin-section-title"><h2 id="traffic-heading">设备与地区</h2><span>{data.trafficBreakdown.start} – {data.trafficBreakdown.end}</span></div>
          <p>最近 28 个完整日，按访问次数算占比，不是人数。每组至少要有 {data.minimumGroup} 个不同访问标识才单独显示。设备与地区不交叉。</p>
          <div className="overview-grid">
            <article><h3>手机设备类别</h3><p>仅从已有浏览器标识区分 iPhone 和 Android 手机；无法可靠识别具体型号，其他或无法判断的设备仍计入总访问量。</p><AccessMix data={data.trafficBreakdown.phones} type="phones" /></article>
            <article><h3>国家／地区</h3><p>沿用访问时已记录的粗略 IP 归属，可能与实际位置不同。</p><AccessMix data={data.trafficBreakdown.country} type="country" /></article>
            <article><h3>中国内地省级分布</h3><p>分母只含已归为中国内地的访问。未识别到省级的信息归为未知，不展示城市。</p><AccessMix data={data.trafficBreakdown.province} type="province" /></article>
          </div>
        </section>}

        <section id="overview-style" className="admin-section overview-section" aria-labelledby="style-heading">
          <div className="admin-section-title"><h2 id="style-heading">样式偏好</h2><span>账户已保存的设置</span></div>
          <p>非默认值表示账户现在保存了不同设置。等于默认值不代表用户主动选择，也不代表从未选择；图标未在服务器记录。</p>
          <div className="overview-grid">
            {Object.entries(data.styles).map(([field, value]) => <article key={field}><h3>{value.title}</h3><Bars data={value} /></article>)}
          </div>
        </section>

        <p className="admin-updated">少于 {data.minimumGroup} 人的小组会合并或隐藏；若总量与已知数能反推小组，相应指标也不展示。不提供个人或任意筛选。</p>
      </>}
    </>
  );
}
