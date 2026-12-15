import { Link } from 'react-router-dom';
import Avatar from '../../shared/components/Avatar';
import { Icon } from '../../shared/components/Icons';
import { StreakBadge, streakStatus, useSnapFriends } from './StreakList';

const sent = (v) => (v ? 'Sent today' : 'Not yet today');

export default function Streaks() {
  const { rows, err, reload } = useSnapFriends();
  const active = (rows || []).filter((f) => f.streak > 0).sort((a, b) => b.streak - a.streak);
  const rest = (rows || []).filter((f) => f.streak === 0);
  return (
    <div className="page">
      <h1>Streaks</h1>
      <div className="card">
        <b>How streaks work</b>
        <p className="muted small">When you and a friend both send each other a photo or video Snap on the same day, your streak grows by one. Texts, reactions and posts do not count. Miss a whole day and it starts over. Days follow Indian time.</p>
      </div>
      {err && <p className="error" role="alert">{err} <button className="link-btn" onClick={reload}>Retry</button></p>}
      {rows === null && <div className="skeleton short" aria-busy="true" />}
      {active.map((f) => (
        <div key={f.user_id} className="card streak-detail">
          <div className="row"><Avatar profile={f} size={48} /><div className="grow"><b>{f.display_name}</b><div className="muted small">@{f.username}</div></div><StreakBadge f={f} /></div>
          <p className="streak-status">{streakStatus(f)}</p>
          <div className="row chips-row">
            <span className={'chip' + (f.you_sent_today ? ' on' : '')}>You: {sent(f.you_sent_today)}</span>
            <span className={'chip' + (f.they_sent_today ? ' on' : '')}>{f.display_name}: {sent(f.they_sent_today)}</span>
          </div>
          <div className="row"><span className="muted small grow">Best streak: {f.best_streak}</span><Link to="/snaps/camera" className="btn small-btn"><Icon name="camera" size={16} /> Send a Snap</Link></div>
        </div>
      ))}
      {rows && active.length === 0 && <div className="empty"><h2>No active streaks</h2><p className="muted">Send a Snap to a friend. When they send one back today, your first streak begins.</p><Link to="/snaps/camera" className="btn">Open camera</Link></div>}
      {rest.length > 0 && <h2>Friends without a streak yet</h2>}
      {rest.map((f) => (
        <div key={f.user_id} className="person"><Avatar profile={f} size={40} /><div className="grow"><div className="nm">{f.display_name}</div><div className="muted small">{streakStatus(f)}</div></div></div>
      ))}
    </div>
  );
}
