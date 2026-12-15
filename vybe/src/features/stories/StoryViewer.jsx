import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../../shared/components/Avatar';
import { useAuth } from '../auth/AuthContext';
import { logError } from '../../shared/lib/logError';
import {
  markStoryViewed, reactToStory, replyToStory, fetchViewers, deleteStory,
  fetchHighlights, createHighlight, addToHighlight, storyError,
} from './stories';

const REACTIONS = ['❤️', '🔥', '😂', '😮', '😢', '👏'];
const bgCss = (b) => { const c = (b || '#722F37').split(','); return c.length > 1 ? `linear-gradient(160deg, ${c[0]}, ${c[1]})` : c[0]; };

// Renders overlays saved by the story editor: [{type:'text'|'emoji', t|e, x, y, rot, scale, color}], x/y are 0..1 of the frame.
function Overlays({ items }) {
  return (items || []).map((o, i) => (
    <div key={i} className="story-overlay" style={{ left: `${(o.x ?? 0.5) * 100}%`, top: `${(o.y ?? 0.5) * 100}%`,
      transform: `translate(-50%,-50%) rotate(${o.rot || 0}deg) scale(${o.scale || 1})`, color: o.color || '#FFF1DC' }}>
      {o.type === 'emoji' ? o.e : o.t}
    </div>
  ));
}

export default function StoryViewer({ stories: initial, author, onClose, onEnd, onStoryDeleted }) {
  const auth = useAuth();
  const myId = auth?.user?.id;
  const [stories, setStories] = useState(initial);
  const [idx, setIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [hold, setHold] = useState(false);
  const [sheet, setSheet] = useState(null);       // null | 'viewers' | 'highlight'
  const [typing, setTyping] = useState(false);
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [sheetData, setSheetData] = useState([]);
  const [newTitle, setNewTitle] = useState('');
  const videoRef = useRef(null);
  const audioRef = useRef(null);
  const pausedRef = useRef(false);
  const story = stories[idx];
  const mine = story?.author_id === myId;
  const paused = hold || !!sheet || typing;
  pausedRef.current = paused;

  const next = useCallback(() => {
    setProgress(0);
    if (idx + 1 < stories.length) setIdx(idx + 1); else onEnd();
  }, [idx, stories.length, onEnd]);
  const prev = useCallback(() => { setProgress(0); setIdx((i) => Math.max(0, i - 1)); }, []);
  const nextRef = useRef(next); nextRef.current = next;

  // images + text stories: timer-driven progress
  useEffect(() => {
    if (!story || story.media_type === 'video') return undefined;
    let raf; let last = performance.now(); let elapsed = 0;
    const tick = (now) => {
      if (!pausedRef.current) {
        elapsed += now - last;
        setProgress(Math.min(elapsed / story.duration_ms, 1));
        if (elapsed >= story.duration_ms) { nextRef.current(); return; }
      }
      last = now; raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [story?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // count the view (never your own; the database also refuses it)
  useEffect(() => {
    if (story && !mine && !story.viewed) markStoryViewed(story.id).catch((e) => logError('mark_story_viewed', e));
  }, [story?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // music: play only the chosen section, at the chosen volume
  useEffect(() => {
    const a = audioRef.current; const m = story?.music;
    if (!a) return undefined;
    if (!m?.preview_url) { a.pause(); return undefined; }
    a.src = m.preview_url; a.volume = Number(m.volume ?? 0.8); a.currentTime = Number(m.clip_start_sec || 0);
    a.play().catch((e) => logError('story music play', e));
    const stop = () => { if (a.currentTime >= Number(m.clip_start_sec || 0) + Number(m.clip_duration_sec || 15)) a.pause(); };
    a.addEventListener('timeupdate', stop);
    return () => { a.removeEventListener('timeupdate', stop); a.pause(); };
  }, [story?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // pause / resume media while holding, typing or a sheet is open
  useEffect(() => {
    const v = videoRef.current; const a = audioRef.current;
    if (paused) { v?.pause(); a?.pause(); }
    else { v?.play().catch(() => {}); if (story?.music?.preview_url) a?.play().catch(() => {}); }
  }, [paused]); // eslint-disable-line react-hooks/exhaustive-deps

  // tap left third = back, right = next, hold = pause
  const downAt = useRef(0);
  function onDown(e) { if (e.target.closest('[data-ui]')) return; downAt.current = Date.now(); setHold(true); }
  function onUp(e) {
    if (e.target.closest('[data-ui]')) return;
    setHold(false);
    if (Date.now() - downAt.current < 250) {
      const r = e.currentTarget.getBoundingClientRect();
      (e.clientX - r.left) < r.width / 3 ? prev() : next();
    }
  }

  async function react(emoji) {
    try { await reactToStory(story.id, emoji); setStories((s) => s.map((x) => (x.id === story.id ? { ...x, my_reaction: emoji } : x))); setNote('Reaction sent'); }
    catch (e) { setNote(storyError(e)); }
    setTimeout(() => setNote(''), 2000);
  }
  async function sendReply(e) {
    e.preventDefault();
    const t = reply.trim(); if (!t) return;
    try { await replyToStory(story.id, t); setReply(''); setNote('Reply sent in chat'); }
    catch (er) { setNote(storyError(er)); }
    setTimeout(() => setNote(''), 2500);
  }
  async function openViewers() { setSheet('viewers'); try { setSheetData(await fetchViewers(story.id)); } catch (e) { setNote(storyError(e)); } }
  async function openHighlight() { setSheet('highlight'); try { setSheetData(await fetchHighlights(myId)); } catch (e) { setNote(storyError(e)); } }
  async function pin(h) { try { await addToHighlight(h.id, [story.id]); setNote(`Added to ${h.title}`); setSheet(null); } catch (e) { setNote(storyError(e)); } }
  async function pinNew(e) {
    e.preventDefault(); if (!newTitle.trim()) return;
    try { await createHighlight({ title: newTitle, storyIds: [story.id] }); setNote('Highlight created'); setNewTitle(''); setSheet(null); }
    catch (er) { setNote(storyError(er)); }
  }
  async function remove() {
    if (!window.confirm('Delete this story? This cannot be undone.')) return;
    try {
      await deleteStory(story);
      onStoryDeleted?.(story.id);
      const rest = stories.filter((s) => s.id !== story.id);
      if (!rest.length) return onEnd();
      setStories(rest); setIdx((i) => Math.min(i, rest.length - 1)); setProgress(0);
    } catch (e) { setNote(storyError(e)); }
  }

  if (!story) return null;
  return (
    <div className="story-viewer" onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={() => setHold(false)}>
      <div className="story-bars" aria-hidden="true">
        {stories.map((s, i) => (
          <span key={s.id} className="story-bar"><i style={{ width: `${(i < idx ? 1 : i === idx ? progress : 0) * 100}%` }} /></span>
        ))}
      </div>
      <header className="story-head" data-ui>
        <Link to={`/u/${author?.username || ''}`} className="story-who"><Avatar profile={author} size={34} /><b>{author?.username}</b></Link>
        <span className="muted small">{new Date(story.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
        {story.audience === 'close_friends' && <span className="cf-badge">Close friends</span>}
        <button className="story-x" onClick={onClose} aria-label="Close stories">✕</button>
      </header>

      <div className="story-stage" style={story.media_type === 'text' ? { background: bgCss(story.background) } : undefined}>
        {story.media_type === 'image' && (story.media_url
          ? <img src={story.media_url} alt="" draggable="false" />
          : <p className="story-fail">This story could not be loaded.</p>)}
        {story.media_type === 'video' && (story.media_url
          ? <video ref={videoRef} key={story.id} src={story.media_url} playsInline autoPlay poster={story.thumb_url || undefined}
              onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
              onEnded={next}
              onLoadedData={(e) => e.currentTarget.play().catch(() => { e.currentTarget.muted = true; e.currentTarget.play().catch(() => {}); })} />
          : <p className="story-fail">This story could not be loaded.</p>)}
        {story.media_type === 'text' && <p className="story-text">{story.text_body}</p>}
        <Overlays items={story.overlays} />
        {story.music && (
          <div className={`music-sticker ${story.music.sticker_style}`}>
            <span aria-hidden="true">♪</span><div><b>{story.music.title}</b><small>{story.music.artist}{story.music.provider === 'demo' ? ' · demo' : ''}</small></div>
          </div>
        )}
        {story.mentions?.length > 0 && (
          <div className="story-mentions" data-ui>
            {story.mentions.map((m) => <Link key={m.id} to={`/u/${m.username}`}>@{m.username}</Link>)}
          </div>
        )}
      </div>
      <audio ref={audioRef} preload="auto" />
      {note && <div className="story-note" role="status">{note}</div>}

      <footer className="story-foot" data-ui>
        {mine ? (
          <div className="story-owner">
            <button className="btn ghost small-btn" onClick={openViewers}>👁 {story.view_count ?? 0} views</button>
            <button className="btn ghost small-btn" onClick={openHighlight}>★ Highlight</button>
            <button className="btn ghost small-btn" onClick={remove}>Delete</button>
          </div>
        ) : (
          <>
            <div className="story-react">
              {REACTIONS.map((e) => <button key={e} className={story.my_reaction === e ? 'on' : ''} onClick={() => react(e)} aria-label={`React ${e}`}>{e}</button>)}
            </div>
            <form className="story-reply" onSubmit={sendReply}>
              <input value={reply} maxLength={500} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
                onChange={(e) => setReply(e.target.value)} placeholder={`Reply to ${author?.username || 'story'}…`} aria-label="Reply to story" />
              <button className="btn small-btn" disabled={!reply.trim()}>Send</button>
            </form>
          </>
        )}
      </footer>

      {sheet && (
        <div className="story-sheet" data-ui>
          <div className="story-sheet-head"><b>{sheet === 'viewers' ? 'Viewers' : 'Add to highlight'}</b><button onClick={() => setSheet(null)} aria-label="Close">✕</button></div>
          {sheet === 'viewers' && (sheetData.length === 0 ? <p className="muted">No views yet.</p> : sheetData.map((v) => (
            <Link key={v.user_id} className="sheet-row" to={`/u/${v.username}`}><Avatar profile={v} size={34} /><span>{v.display_name} <small className="muted">@{v.username}</small></span><span>{v.emoji || ''}</span></Link>
          )))}
          {sheet === 'highlight' && (
            <>
              {sheetData.map((h) => <button key={h.id} className="sheet-row" onClick={() => pin(h)}><span>★ {h.title}</span><small className="muted">{h.item_count} stories</small></button>)}
              <form className="story-reply" onSubmit={pinNew}>
                <input value={newTitle} maxLength={24} onChange={(e) => setNewTitle(e.target.value)} placeholder="New highlight name" aria-label="New highlight name" />
                <button className="btn small-btn" disabled={!newTitle.trim()}>Create</button>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
