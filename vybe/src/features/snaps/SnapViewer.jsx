import { useEffect, useRef, useState } from 'react';
import Avatar from '../../shared/components/Avatar';
import { filterCss, openSnap, snapError } from './snaps';
import './snaps.css';

// Plays a friend's unopened snaps one after another. Each snap can be seen once.
export default function SnapViewer({ snaps, sender, onDone }) {
  const [idx, setIdx] = useState(0);
  const [cur, setCur] = useState(null);
  const [progress, setProgress] = useState(0);
  const [err, setErr] = useState('');
  const doneRef = useRef(onDone); doneRef.current = onDone;
  const snap = snaps[idx];

  const advance = () => { setCur(null); setProgress(0); setErr(''); if (idx + 1 < snaps.length) setIdx(idx + 1); else doneRef.current(); };
  const advanceRef = useRef(advance); advanceRef.current = advance;

  useEffect(() => {                       // open (this is what uses up the single view)
    let off = false;
    setCur(null); setErr('');
    openSnap(snap.id).then((s) => { if (!off) setCur(s); }).catch((e) => { if (!off) setErr(snapError(e)); });
    return () => { off = true; };
  }, [snap.id]);

  useEffect(() => {                       // photos: countdown. Videos: their own length.
    if (!cur || cur.media_type === 'video') return undefined;
    let raf; const t0 = performance.now(); const dur = cur.duration_sec * 1000;
    const tick = (now) => { const p = Math.min((now - t0) / dur, 1); setProgress(p); if (p >= 1) advanceRef.current(); else raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [cur?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="snap-viewer" onClick={(e) => { if (!e.target.closest('button')) advance(); }}>
      <div className="snap-bars">{snaps.map((s, i) => <span key={s.id}><i style={{ width: `${(i < idx ? 1 : i === idx ? progress : 0) * 100}%` }} /></span>)}</div>
      <div className="snap-head"><Avatar profile={sender} size={30} /><b>{sender?.username}</b>
        <button className="story-x" onClick={() => onDone()} aria-label="Close">✕</button></div>
      <div className="snap-stage">
        {!cur && !err && <span className="muted">Opening…</span>}
        {err && <p className="story-fail">{err}</p>}
        {cur?.media_type === 'image' && <img src={cur.url} alt="" draggable="false" style={{ filter: filterCss(cur.filter) }} />}
        {cur?.media_type === 'video' && (
          <video key={cur.id} src={cur.url} autoPlay playsInline style={{ filter: filterCss(cur.filter) }}
            onTimeUpdate={(e) => setProgress(e.currentTarget.duration ? e.currentTarget.currentTime / e.currentTarget.duration : 0)}
            onEnded={advance}
            onLoadedData={(e) => e.currentTarget.play().catch(() => { e.currentTarget.muted = true; e.currentTarget.play().catch(() => {}); })} />
        )}
        {cur?.caption && <div className="snap-caption">{cur.caption}</div>}
      </div>
      <p className="snap-hint">Tap to skip · {cur?.expiry_mode === '24h' ? 'this snap stays for 24 hours' : 'each snap can be seen once'}</p>
    </div>
  );
}
