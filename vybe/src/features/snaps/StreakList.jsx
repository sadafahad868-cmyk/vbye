import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../../shared/components/Avatar';
import { Icon } from '../../shared/components/Icons';
import { fetchSnapFriends, snapError } from './snaps';

// What a streak needs next, in plain words. Both friends must send a photo/video Snap on the same day.
export function streakStatus(f) {
  if (f.streak_done_today) return 'Streak safe for today';
  if (f.you_sent_today && !f.they_sent_today) return `Waiting for ${f.display_name}'s Snap`;
  if (!f.you_sent_today && f.they_sent_today) return 'Your turn to keep the connection going';
  return f.streak_at_risk ? 'Send a Snap today to keep it' : 'Keep the daily Snap going';
}

export function StreakBadge({ f }) {
  return <span className={'streak-pill' + (f.streak_at_risk && !f.streak_done_today ? ' risk' : '')}><Icon name="flame" size={16} />{f.streak}</span>;
}

export function useSnapFriends() {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const load = () => fetchSnapFriends().then((d) => { setRows(d); setErr(''); }).catch((e) => { setErr(snapError(e)); setRows((x) => x || []); });
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return { rows, err, reload: load };
}

export default function StreakList({ friends, limit }) {
  const own = useSnapFriends();
  const rows = friends || own.rows;
  if (rows === null) return <div className="skeleton short" aria-busy="true" />;
  const list = rows.filter((f) => f.streak > 0).sort((a, b) => b.streak - a.streak).slice(0, limit || 100);
  if (!list.length) {
    return <p className="muted small">No streaks yet. Send a Snap to a friend and ask them to send one back today. <Link to="/snaps/camera">Open camera</Link></p>;
  }
  return list.map((f) => (
    <Link key={f.user_id} to="/streaks" className="streak-row">
      <Avatar profile={f} size={44} />
      <span className="grow"><b>{f.display_name}</b><small className="muted">{streakStatus(f)}</small></span>
      <StreakBadge f={f} />
    </Link>
  ));
}
