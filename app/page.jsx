'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';

const currencyFormatter = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
  maximumFractionDigits: 0
});

const compactCurrencyFormatter = new Intl.NumberFormat('en-GB', {
  style: 'currency',
  currency: 'GBP',
  notation: 'compact',
  maximumFractionDigits: 1
});

export default function PensionDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;

    async function load() {
      try {
        setLoading(true);
        const response = await fetch('/api/pension', { cache: 'no-store' });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Unable to load pension data.');
        if (alive) {
          setData(payload);
          setError(null);
        }
      } catch (err) {
        if (alive) setError(err.message);
      } finally {
        if (alive) setLoading(false);
      }
    }

    load();
    const timer = setInterval(load, 5 * 60 * 1000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  const chartRows = useMemo(() => {
    return (data?.rows || []).map((row) => ({
      ...row,
      contributionGrowth: row.growth ?? null
    }));
  }, [data]);

  if (loading && !data) {
    return <div className="loading">Loading your pension tracker…</div>;
  }

  if (error) {
    return (
      <main className="error-card">
        <p className="eyebrow">Setup needed</p>
        <h1>The dashboard could not load your pension data.</h1>
        <p className="muted">Check the Vercel environment variable and make sure the OneDrive file can be downloaded by the server.</p>
        <code>{error}</code>
      </main>
    );
  }

  const { summary, meta } = data;
  const latestRows = [...data.rows].slice(-8).reverse();

  return (
    <main className="dashboard">
      <section className="hero">
        <div className="hero-card">
          <p className="eyebrow">Personal pension tracker</p>
          <h1>Track the pot, not just the payslip.</h1>
          <p>
            This dashboard reads your live spreadsheet through a Vercel API route, turns the rows into a time series and refreshes automatically when the source workbook changes.
          </p>
        </div>

        <aside className="status-card hero-card">
          <span className="status-pill">Live spreadsheet source</span>
          <dl>
            <div>
              <dt>Latest entry</dt>
              <dd>{summary.latestDate}</dd>
            </div>
            <div>
              <dt>Rows loaded</dt>
              <dd>{meta.rowCount}</dd>
            </div>
            <div>
              <dt>Sheet</dt>
              <dd>{meta.sheetName}</dd>
            </div>
          </dl>
        </aside>
      </section>

      <section className="metric-grid" aria-label="Pension summary">
        <Metric label="Current pension value" value={formatCurrency(summary.latestValue)} note="Latest value in the spreadsheet" />
        <Metric label="Change since last entry" value={formatSignedCurrency(summary.monthlyChange)} note="Based on the previous row" />
        <Metric label="Total contributions" value={formatNullableCurrency(summary.totalContributions)} note="Employee + employer where available" />
        <Metric label="Estimated growth" value={formatNullableCurrency(summary.totalGrowth)} note={summary.growthPercent != null ? `${summary.growthPercent}% vs contributions` : 'Add contribution data to calculate %'} />
      </section>

      <section className="grid-two">
        <Panel title="Pension value over time" subtitle="The main view missing from most provider portals.">
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartRows} margin={{ top: 10, right: 20, left: 0, bottom: 8 }}>
                <defs>
                  <linearGradient id="valueFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="currentColor" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="currentColor" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.1)" vertical={false} />
                <XAxis dataKey="dateLabel" tick={{ fill: '#a9b8ca', fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis tickFormatter={compactCurrencyFormatter.format} tick={{ fill: '#a9b8ca', fontSize: 12 }} tickLine={false} axisLine={false} width={70} />
                <Tooltip content={<CurrencyTooltip />} />
                <Area type="monotone" dataKey="value" name="Pension value" stroke="currentColor" fill="url(#valueFill)" strokeWidth={3} dot={false} activeDot={{ r: 5 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Contribution vs growth" subtitle="Useful for seeing what you paid in versus investment movement.">
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartRows} margin={{ top: 10, right: 18, left: 0, bottom: 8 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.1)" vertical={false} />
                <XAxis dataKey="dateLabel" tick={{ fill: '#a9b8ca', fontSize: 12 }} tickLine={false} axisLine={false} minTickGap={28} />
                <YAxis tickFormatter={compactCurrencyFormatter.format} tick={{ fill: '#a9b8ca', fontSize: 12 }} tickLine={false} axisLine={false} width={68} />
                <Tooltip content={<CurrencyTooltip />} />
                <Legend wrapperStyle={{ color: '#a9b8ca' }} />
                <Bar dataKey="contributions" name="Contributions" radius={[6, 6, 0, 0]} />
                <Bar dataKey="contributionGrowth" name="Growth" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </section>

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="panel-header">
          <div>
            <h2>Latest tracked entries</h2>
            <p className="sub">Showing the most recent rows from your spreadsheet.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Pension value</th>
                <th>Contributions</th>
                <th>Growth</th>
              </tr>
            </thead>
            <tbody>
              {latestRows.map((row) => (
                <tr key={`${row.dateLabel}-${row.index}`}>
                  <td>{row.dateLabel}</td>
                  <td>{formatCurrency(row.value)}</td>
                  <td>{formatNullableCurrency(row.contributions)}</td>
                  <td>{formatNullableCurrency(row.growth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {meta.warnings?.length > 0 && (
        <section className="panel" style={{ marginTop: 16 }}>
          <h2>Mapping notes</h2>
          <p className="sub">Detected columns: date = {meta.mapping.date || 'not found'}, value = {meta.mapping.value || 'not found'}, contributions = {meta.mapping.contributions || 'not found'}, growth = {meta.mapping.growth || 'not found'}.</p>
          <ul className="muted">
            {meta.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        </section>
      )}
    </main>
  );
}

function Metric({ label, value, note }) {
  return (
    <article className="metric-card">
      <p className="metric-label">{label}</p>
      <p className="metric-value">{value}</p>
      <p className="metric-note">{note}</p>
    </article>
  );
}

function Panel({ title, subtitle, children }) {
  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
          <p className="sub">{subtitle}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function CurrencyTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: '#102035', border: '1px solid rgba(255,255,255,0.16)', borderRadius: 14, padding: 12 }}>
      <strong>{label}</strong>
      {payload.map((item) => (
        <div key={item.dataKey} style={{ color: '#dce9f7', marginTop: 6 }}>
          {item.name}: {formatNullableCurrency(item.value)}
        </div>
      ))}
    </div>
  );
}

function formatCurrency(value) {
  return currencyFormatter.format(Number(value || 0));
}

function formatNullableCurrency(value) {
  if (value == null || Number.isNaN(Number(value))) return 'Not tracked';
  return formatCurrency(value);
}

function formatSignedCurrency(value) {
  const number = Number(value || 0);
  const formatted = currencyFormatter.format(Math.abs(number));
  if (number > 0) return `+${formatted}`;
  if (number < 0) return `-${formatted}`;
  return formatted;
}
