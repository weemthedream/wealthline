import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { savesSettled } from '../health/saves.js';

const weekday = (date, style) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: style });

// This week's health score beside the money. Only shown once someone has joined
// Health; there's nothing to dismiss if they haven't.
export default function HealthCard({ onNavigate }) {
  const [health, setHealth] = useState(null);

  useEffect(() => {
    let live = true;
    savesSettled()
      .then(api.getHealthSummary)
      .then((h) => live && setHealth(h))
      .catch(() => {}); // the budgeting page stands on its own
    return () => {
      live = false;
    };
  }, []);

  if (!health?.joined) return null;

  const diff = health.lastWeekSoFar === null ? null : health.total - health.lastWeekSoFar;
  return (
    <section className="panel health-card" aria-labelledby="health-card-title">
      <div>
        <div className="kpi-label" id="health-card-title">
          Health this week
        </div>
        <div className="safe-value">{health.total.toFixed(1)}</div>
        <p className="safe-note">
          {health.today.toFixed(1)} of {health.dayMax} today
          {diff !== null &&
            (Math.abs(diff) < 0.05
              ? ', level with this point last week'
              : `, ${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'ahead of' : 'behind'} this point last week`)}
          .
        </p>
      </div>
      <ol className="health-week">
        {health.week.map((d) => (
          <li
            key={d.date}
            aria-label={`${weekday(d.date, 'long')}: ${d.score === null ? 'no score' : d.score.toFixed(1)}`}
          >
            <span className="health-bar" aria-hidden="true">
              <span style={{ height: `${Math.max(0, Math.min(1, (d.score || 0) / health.dayMax)) * 100}%` }} />
            </span>
            <span aria-hidden="true">{weekday(d.date, 'narrow')}</span>
          </li>
        ))}
      </ol>
      <button className="link-btn" onClick={() => onNavigate('health')}>
        Open Health
      </button>
    </section>
  );
}
