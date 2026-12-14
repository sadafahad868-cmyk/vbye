import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../components/Avatar';
import SnapViewer from '../components/SnapViewer';
import { useAuth } from '../features/auth/AuthContext';
import { supabase } from '../lib/supabase';
import { fetchSnapFriends, fetchSnapInbox, fetchSnapSent, unsendSnap, snapError } from '../lib/snaps';
import '../snaps.css';

export default function SnapInbox() {
  const auth = useAuth();
  const myId = auth?.user?.id;
  const [friends, setFriends] = useState(null);
  const [inbox, setInbox] = useState([]);
  const [sent, setSent] = useState([]);
  const [err, setErr] = useState('');
  const [viewing, setViewing] = useState(null);   // { sender, snaps }

  const load = useCallback(async () => {
    try {
      const [f, i, s] = await Promise.all([fetchSnapFriends(), fetchSnapInbox(), fetchSnapSent()]);
      setFriends(f); setInbox(i); setSent(s); setErr('');
    } catch (e) { setErr(snapError(e)); setFriends((x) => x || []); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // new snaps appear instantly
  useEffect(() => {
    if (!myId) return undefined;
    const ch = supabase.channel(`snaps-${myId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'snaps', filter: `recipient_id=eq.${myId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [myId, load]);

  function view(friend) {
    const snaps = inbox.filter((s) => s.sender_id === friend.user_id);
    if (snaps.length) setViewing({ sender: { username: friend.username, display_name: friend.display_name, avatar_url: friend.avatar_url }, snaps });
  }
  async function unsend(s) {
    try { await unsendSnap(s.id); setSent((x) => x.filter((y) => y.id !== s.id)); } catch (e) { setErr(snapError(e)); }
  }

  if (viewing) return <SnapViewer snaps={viewing.snaps} sender={viewing.sender} onDone={() => { setViewing(null); load(); }} />;
  return (
    <div className="page snap-page">
      <div className="row"><h1 className="grow">Snaps</h1><Link to="/snaps/camera" className="btn small-btn">📷 New snap</Link></div>
      {err && <p className="error" role="alert">{err} <button className="link-btn" onClick={load}>Retry</button></p>}
      {friends === null && <p className="muted">Loading…</p>}
      {friends?.length === 0 && (
        <div className="empty"><h2>No snap friends yet</h2>
          <p className="muted">Snaps go to friends: people who follow you and you follow back. Find people in <Link to="/explore">Explore</Link>.</p></div>
      )}
      {friends?.map((f) => (
        <button key={f.user_id} className={`snap-row ${f.unopened ? 'new' : ''}`} onClick={() => view(f)} disabled={!f.unopened && !f.replayable}>
          <Avatar profile={f} size={46} />
          <span className="snap-who"><b>{f.display_name}</b><small className="muted">@{f.username}</small></span>
          <span className="snap-meta">
            {f.unopened > 0 && <span className="badge">{f.unopened} new</span>}
            {!f.unopened && f.replayable > 0 && <span className="badge new">Replay</span>}
            {f.streak > 0 && <span className={`streak ${f.streak_at_risk ? 'risk' : ''}`} title={f.streak_at_risk ? 'Send a snap today to keep your streak' : `Best: ${f.best_streak}`}>🔥 {f.streak}{f.streak_at_risk ? ' ⌛' : ''}</span>}
          </span>
        </button>
      ))}
      {sent.length > 0 && <h2 className="snap-sub">Sent</h2>}
      {sent.map((s) => (
        <div key={s.id} className="snap-row sent">
          <Avatar profile={s} size={34} />
          <span className="snap-who"><b>@{s.username}</b><small className="muted">{s.opened_at ? 'Opened' : 'Delivered'} · {new Date(s.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small></span>
          {!s.opened_at && <button className="link-btn" onClick={() => unsend(s)}>Unsend</button>}
        </div>
      ))}
      <p className="muted small">Streaks grow when you and a friend both send a snap on the same day. Miss a whole day and it resets.</p>
    </div>
  );
}
