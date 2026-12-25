import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { friendlyAuthError, validatePassword } from '../lib/validate';
import { removeMyFiles } from '../lib/storage';
import Avatar from '../components/Avatar';
import { addCloseFriend, hideStoriesFrom, listCloseFriends, listHiddenFrom, removeCloseFriend, storyError, unhideStoriesFrom } from '../lib/stories';
import { logError } from '../lib/logError';
import { unregisterPushToken } from '../push';

const NOTIFS = [['follows', 'New followers'], ['requests', 'Friend and follow requests'], ['likes', 'Likes'], ['comments', 'Comments'], ['messages', 'Messages and message requests'], ['groups', 'Group invitations']];

function StoryPrivacySettings() {
  const [closeFriends, setCloseFriends] = useState(null);
  const [hiddenFrom, setHiddenFrom] = useState(null);
  const [matches, setMatches] = useState([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [searchErr, setSearchErr] = useState('');

  const load = useCallback(async () => {
    try {
      const [close, hidden] = await Promise.all([listCloseFriends(), listHiddenFrom()]);
      setCloseFriends(close);
      setHiddenFrom(hidden);
      setErr('');
    } catch (e) {
      setErr(storyError(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const term = query.trim().replace(/^@/, '');
    setSearchErr('');
    if (!term) { setMatches([]); return undefined; }
    let off = false;
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase.rpc('search_profiles', { p_q: term, p_limit: 10, p_offset: 0 });
        if (off) return;
        if (error) {
          logError('search_story_audience', error);
          setSearchErr('Could not search accounts. Try again.');
        } else {
          setMatches(data || []);
        }
      } catch (error) {
        if (!off) {
          logError('search_story_audience', error);
          setSearchErr('Could not search accounts. Try again.');
        }
      }
    }, 250);
    return () => { off = true; clearTimeout(timer); };
  }, [query]);

  async function change(kind, person) {
    const key = `${kind}:${person.id}`;
    setBusy(key);
    setErr('');
    try {
      const list = kind === 'close' ? closeFriends : hiddenFrom;
      const exists = list?.some((p) => p.id === person.id);
      if (kind === 'close') {
        if (exists) await removeCloseFriend(person.id); else await addCloseFriend(person.id);
      } else if (exists) {
        await unhideStoriesFrom(person.id);
      } else {
        await hideStoriesFrom(person.id);
      }
      await load();
    } catch (e) {
      setErr(storyError(e));
    } finally {
      setBusy('');
    }
  }

  function peopleList(title, people, kind) {
    if (!people?.length) return null;
    return (
      <>
        <h3>{title}</h3>
        {people.map((p) => (
          <div className="person" key={p.id}>
            <Avatar profile={p} size={36} />
            <span className="grow">{p.display_name} <small className="muted">@{p.username}</small></span>
            <button className="link-btn" disabled={!!busy} onClick={() => change(kind, p)}>Remove</button>
          </div>
        ))}
      </>
    );
  }

  return (
    <div className="group">
      <h2>Story audience</h2>
      <p className="muted small">Choose who can see Close friends stories and who should not see any of your stories.</p>
      {err && <p className="error" role="alert">{err} <button className="link-btn" onClick={load}>Retry lists</button></p>}
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find an account by username" aria-label="Find a story audience account" autoCapitalize="none" />
      {searchErr && <p className="error" role="alert">{searchErr}</p>}
      {matches.map((p) => (
        <div className="person" key={p.id}>
          <Avatar profile={p} size={36} />
          <span className="grow">{p.display_name} <small className="muted">@{p.username}</small></span>
          <div className="row-btns">
            <button className="btn ghost small-btn" disabled={!!busy || closeFriends === null} onClick={() => change('close', p)}>
              {closeFriends?.some((f) => f.id === p.id) ? 'Remove close friend' : 'Add close friend'}
            </button>
            <button className="btn ghost small-btn" disabled={!!busy || hiddenFrom === null} onClick={() => change('hidden', p)}>
              {hiddenFrom?.some((f) => f.id === p.id) ? 'Unhide stories' : 'Hide stories'}
            </button>
          </div>
        </div>
      ))}
      {closeFriends === null || hiddenFrom === null
        ? <div className="skeleton short" aria-busy="true" />
        : <>{peopleList('Close friends', closeFriends, 'close')}{peopleList('Hidden from', hiddenFrom, 'hidden')}</>}
    </div>
  );
}

export default function Settings() {
  const { user, profile, refreshProfile } = useAuth();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pwMsg, setPwMsg] = useState({ t: '', ok: false });
  const [confirm, setConfirm] = useState('');
  const [delErr, setDelErr] = useState('');
  const [note, setNote] = useState('');
  const [isMod, setIsMod] = useState(false);
  useEffect(() => { supabase.rpc('is_moderator').then(({ data }) => setIsMod(Boolean(data))); }, []);
  if (!profile) return <div className="skeleton" />;

  async function save(patch) {
    setNote('');
    const { error } = await supabase.from('profiles').update(patch).eq('id', user.id);
    if (error) return setNote('Could not save that setting.');
    await refreshProfile(); setNote('Saved');
  }
  function toggleTheme() {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = dark ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch { /* ignore */ }
  }
  async function changePw(e) {
    e.preventDefault();
    const v = validatePassword(pw);
    if (v) return setPwMsg({ t: v, ok: false });
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return setPwMsg({ t: friendlyAuthError(error), ok: false });
    setPw(''); setPwMsg({ t: 'Password updated.', ok: true });
  }
  async function logout() {
    await unregisterPushToken();
    await supabase.auth.signOut();
    nav('/login', { replace: true });
  }
  async function deleteAccount() {
    setDelErr('');
    try {
      await removeMyFiles(user.id);
    } catch (error) {
      logError('delete_account_files', error);
      setDelErr('Could not remove all uploaded media. Account was not deleted; try again or contact support.');
      return;
    }
    const { error } = await supabase.rpc('delete_my_account');
    if (error) return setDelErr('Could not delete the account. Try again.');
    await unregisterPushToken();
    await supabase.auth.signOut();
    nav('/signup', { replace: true });
  }
  const prefs = profile.notif_prefs || {};

  return (
    <div className="page">
      <h1>Settings</h1>
      {note && <p className="muted small" role="status">{note}</p>}
      <div className="group">
        <h2>Account</h2>
        <Link to="/profile/edit">Edit profile</Link><Link to="/studio">Theme Studio</Link><Link to="/store">Store and purchases</Link>
        <Link to="/saved">Saved posts</Link><Link to="/stories/archive">Story archive</Link>{isMod && <Link to="/admin">Moderation queue</Link>}
        <button className="link-btn" onClick={toggleTheme}>Switch light or dark theme</button>
      </div>
      <div className="group">
        <h2>Privacy</h2>
        <label className="switch"><input type="checkbox" checked={profile.is_private} onChange={(e) => save({ is_private: e.target.checked })} /><span>Private profile<small className="hint">Only approved followers see your posts and reels.</small></span></label>
        <label className="form">Who can message you
          <select value={profile.message_policy} onChange={(e) => save({ message_policy: e.target.value })}>
            <option value="everyone">Everyone (new people send a request)</option>
            <option value="following">Only people I follow</option>
            <option value="nobody">Nobody</option>
          </select>
        </label>
        <label className="switch"><input type="checkbox" checked={profile.show_online} onChange={(e) => save({ show_online: e.target.checked })} /><span>Show when I am online<small className="hint">Visible only inside chats.</small></span></label>
        <Link to="/settings/blocked">Blocked accounts</Link>
      </div>
      <StoryPrivacySettings />
      <div className="group">
        <h2>Notifications</h2>
        {NOTIFS.map(([k, label]) => (
          <label className="switch" key={k}><input type="checkbox" checked={prefs[k] !== false} onChange={(e) => save({ notif_prefs: { ...prefs, [k]: e.target.checked } })} /><span>{label}</span></label>
        ))}
      </div>
      <form className="form group" onSubmit={changePw}>
        <h2>Change password</h2>
        <label>New password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {pwMsg.t && <p className={pwMsg.ok ? 'ok' : 'error'} role="alert">{pwMsg.t}</p>}
        <button className="btn ghost">Update password</button>
      </form>
      <div className="group"><h2>Safety</h2><p className="muted small">To report something, tap Report on any post, reel, comment, profile or chat. Reports go to our moderators.</p></div>
      <button className="btn ghost" onClick={logout}>Log out</button>
      <div className="group danger">
        <h2>Delete account</h2>
        <p className="muted small">This permanently removes your account, posts, reels, stories, snaps and uploaded photos. Type your username to confirm.</p>
        <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={profile.username} aria-label="Confirm username" />
        {delErr && <p className="error" role="alert">{delErr}</p>}
        <button className="btn danger-btn" disabled={confirm !== profile.username} onClick={deleteAccount}>Delete my account</button>
      </div>
    </div>
  );
}
