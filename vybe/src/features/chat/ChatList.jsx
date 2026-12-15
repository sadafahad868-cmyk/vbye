import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../../shared/lib/supabase';
import { useAuth } from '../auth/AuthContext';
import { timeAgo } from '../../shared/lib/time';
import Avatar from '../../shared/components/Avatar';
import StreakList, { StreakBadge, useSnapFriends } from '../snaps/StreakList';

const nameOf = (c) => (c.is_group ? c.title : c.display_name) || 'Chat';
const FILTERS = [['all', 'All'], ['unread', 'Unread'], ['streaks', 'Streaks'], ['groups', 'Groups']];

export default function ChatList() {
  const { user } = useAuth();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const friends = useSnapFriends();
  const byUser = useMemo(() => Object.fromEntries((friends.rows || []).map((f) => [f.user_id, f])), [friends.rows]);

  const latest = useRef(0);

  const load = useCallback(async () => {
    const seq = ++latest.current;
    const { data, error } = await supabase.rpc('chat_list');
    if (seq !== latest.current) return; // a newer request replaced this one; drop the stale counts
    if (error) return setErr('Could not load chats.');
    setErr(''); setRows(data);
  }, []);

  useEffect(() => {
    load();
    const ch = supabase.channel('chatlist:' + user.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${user.id}` }, load)
      .subscribe((status) => { if (status === 'SUBSCRIBED') load(); });
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    window.addEventListener('chat-read', load);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('chat-read', load);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(ch);
    };
  }, [load, user.id]);

  async function respond(id, accept) {
    const { error } = await supabase.rpc('respond_conversation', { p_cid: id, p_accept: accept });
    if (error) return setErr('Could not do that. Try again.');
    load();
  }
  const invites = rows?.filter((r) => r.status === 'invited') || [];
  const reqs = rows?.filter((r) => r.status === 'request') || [];
  const term = q.trim().toLowerCase();
  const chats = (rows?.filter((r) => r.status === 'active') || []).filter((c) => {
    if (term && !nameOf(c).toLowerCase().includes(term)) return false;
    if (filter === 'unread') return c.unread > 0 || byUser[c.other_id]?.unopened > 0;
    if (filter === 'groups') return c.is_group;
    return true;
  });

  return (
    <div className="page">
      <div className="row"><h1 className="grow">Your conversations</h1><Link className="icon-btn" to="/chats/new" aria-label="New chat"><Icon2 /></Link></div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
      <div className="filter-tabs" role="tablist">
        {FILTERS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? 'on' : ''} onClick={() => setFilter(id)}>{label}</button>
        ))}
      </div>
      {err && <p className="error" role="alert">{err}</p>}
      {rows === null && <div className="skeleton short" />}
      {filter === 'streaks' ? (
        <><StreakList friends={friends.rows} /><Link to="/streaks" className="btn light">View all Streaks</Link></>
      ) : (
        <>
          {filter === 'all' && invites.length > 0 && <h2>Group invitations</h2>}
          {filter === 'all' && invites.map((c) => (
            <div className="person" key={c.id}>
              <Avatar profile={{ display_name: c.title }} size={44} />
              <div className="grow"><div className="nm">{c.title}</div><div className="muted small">Invited you to a group</div></div>
              <button className="btn small-btn" onClick={() => respond(c.id, true)}>Join</button>
              <button className="btn ghost small-btn" onClick={() => respond(c.id, false)}>Decline</button>
            </div>
          ))}
          {filter === 'all' && reqs.length > 0 && <h2>Message requests</h2>}
          {filter === 'all' && reqs.map((c) => (
            <div className="person" key={c.id}>
              <Avatar profile={c} size={44} />
              <div className="grow"><div className="nm">{nameOf(c)}</div><div className="muted small clamp">{c.last_message_preview}</div></div>
              <button className="btn small-btn" onClick={() => respond(c.id, true)}>Accept</button>
              <button className="btn ghost small-btn" onClick={() => respond(c.id, false)}>Delete</button>
            </div>
          ))}
          {rows && chats.length === 0 && (
            <div className="empty"><h2>{filter === 'all' && !term ? 'No chats yet' : 'Nothing here'}</h2>
              <p className="muted">{filter === 'unread' ? 'You are all caught up.' : filter === 'groups' ? 'No group chats yet.' : 'Start one with a friend or create a group.'}</p></div>
          )}
          {chats.map((c) => {
            const f = c.is_group ? null : byUser[c.other_id];
            return (
              <div className={'person chat-row' + (f?.unopened ? ' has-snap' : '')} key={c.id}>
                <Link className="chat-main" to={`/chats/${c.id}`}>
                  <Avatar profile={c.is_group ? { display_name: c.title } : c} size={46} />
                  <span className="grow">
                    <span className="nm">{nameOf(c)}{c.is_group && <span className="pill tiny">Group</span>}</span>
                    <span className="muted small clamp block">{c.last_message_preview || 'Say hi'}</span>
                  </span>
                </Link>
                <div className="right">
                  <div className="muted small">{timeAgo(c.last_message_at)}</div>
                  <div className="row tags">
                    {f?.streak > 0 && <StreakBadge f={f} />}
                    {f?.unopened > 0 && <Link to="/snaps" className="badge new" aria-label="Open new Snap">New Snap</Link>}
                    {c.unread > 0 && <span className="badge">{c.unread}</span>}
                  </div>
                </div>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function Icon2() { return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg>; }
