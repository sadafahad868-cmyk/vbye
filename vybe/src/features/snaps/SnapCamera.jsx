import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Avatar from '../../shared/components/Avatar';
import { resizeImage } from '../../shared/lib/image';
import {
  FILTERS, filterCss, fetchSnapFriends, sendSnap, uploadSnapFile, snapError,
  SNAP_IMAGE_TYPES, SNAP_VIDEO_TYPES, SNAP_MAX_BYTES, SNAP_MAX_VIDEO_SECONDS,
} from './snaps';
import './snaps.css';

const friendly = (msg) => Object.assign(new Error(msg), { friendly: true });
const pickMime = () => ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => window.MediaRecorder?.isTypeSupported?.(m));

function videoLength(url) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = () => resolve(v.duration);
    v.onerror = () => reject(friendly('This video cannot be read on this device.'));
    v.src = url;
  });
}

export default function SnapCamera() {
  const nav = useNavigate();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const recRef = useRef(null);
  const chunks = useRef([]);
  const timer = useRef(null);
  const uploaded = useRef({ path: null, key: '' });   // survives Retry: no duplicate uploads
  const sentRef = useRef(false);

  const [step, setStep] = useState('camera');          // camera | edit | send
  const [facing, setFacing] = useState('user');
  const [camErr, setCamErr] = useState('');
  const [filter, setFilter] = useState('none');
  const [recording, setRecording] = useState(false);
  const [secs, setSecs] = useState(0);
  const [shot, setShot] = useState(null);              // { file, url, type, seconds }
  const [caption, setCaption] = useState('');
  const [photoSecs, setPhotoSecs] = useState(5);
  const [expiry, setExpiry] = useState('once');   // once | 24h
  const [friends, setFriends] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [err, setErr] = useState('');

  const stopCamera = useCallback(() => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; }, []);

  const startCamera = useCallback(async (mode) => {
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) { setCamErr('The camera is not available here. Use "Gallery" to pick a photo or video.'); return; }
    const video = { facingMode: mode, width: { ideal: 1080 }, height: { ideal: 1920 } };
    let s = null;
    try { s = await navigator.mediaDevices.getUserMedia({ video, audio: true }); }
    catch { try { s = await navigator.mediaDevices.getUserMedia({ video, audio: false }); } catch { /* handled below */ } }
    if (!s) { setCamErr('Camera permission was denied or no camera was found. Allow camera access, or use "Gallery".'); return; }
    streamRef.current = s; setCamErr('');
    if (videoRef.current) { videoRef.current.srcObject = s; videoRef.current.play().catch(() => {}); }
  }, [stopCamera]);

  useEffect(() => { if (step === 'camera') startCamera(facing); else stopCamera(); }, [step, facing, startCamera, stopCamera]);
  useEffect(() => () => { stopCamera(); clearInterval(timer.current); }, [stopCamera]);
  useEffect(() => () => { if (shot?.url) URL.revokeObjectURL(shot.url); }, [shot?.url]);   // no leaked object URLs

  function accept(file, type, seconds) { setShot({ file, url: URL.createObjectURL(file), type, seconds }); uploaded.current = { path: null, key: '' }; setStep('edit'); }

  function takePhoto() {
    const v = videoRef.current;
    if (!v?.videoWidth) return setErr('The camera is not ready yet.');
    const w = Math.min(1080, v.videoWidth); const h = Math.round(w * (v.videoHeight / v.videoWidth));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); }   // selfies are mirrored, like the preview
    ctx.drawImage(v, 0, 0, w, h);
    c.toBlob((b) => (b ? accept(new File([b], 'snap.jpg', { type: 'image/jpeg' }), 'image', photoSecs) : setErr('Could not take the photo. Try again.')), 'image/jpeg', 0.88);
  }

  function startRecording() {
    setErr('');
    if (!window.MediaRecorder || !streamRef.current) return setErr('Video recording is not supported on this device. Use "Gallery".');
    const mimeType = pickMime();
    let rec;
    try { rec = new MediaRecorder(streamRef.current, mimeType ? { mimeType } : undefined); } catch (e) { return setErr(snapError(e)); }
    chunks.current = []; recRef.current = rec; setSecs(0);
    rec.ondataavailable = (e) => { if (e.data.size) chunks.current.push(e.data); };
    rec.onstop = () => {
      clearInterval(timer.current); setRecording(false);
      const type = (rec.mimeType || mimeType || 'video/webm').startsWith('video/mp4') ? 'video/mp4' : 'video/webm';
      const blob = new Blob(chunks.current, { type });
      const seconds = Math.max(1, Math.min(SNAP_MAX_VIDEO_SECONDS, Math.ceil((Date.now() - rec.startedAt) / 1000)));
      if (blob.size > SNAP_MAX_BYTES) return setErr('That video is larger than 25 MB. Record a shorter one.');
      accept(new File([blob], `snap.${type === 'video/mp4' ? 'mp4' : 'webm'}`, { type }), 'video', seconds);
    };
    rec.startedAt = Date.now(); rec.start(); setRecording(true);
    timer.current = setInterval(() => {
      const s = Math.floor((Date.now() - rec.startedAt) / 1000); setSecs(s);
      if (s >= SNAP_MAX_VIDEO_SECONDS && rec.state === 'recording') rec.stop();
    }, 250);
  }
  const stopRecording = () => { if (recRef.current?.state === 'recording') recRef.current.stop(); };

  async function fromGallery(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setErr('');
    try {
      if (SNAP_IMAGE_TYPES.includes(f.type)) {
        accept(new File([await resizeImage(f, 1080, 0.85)], 'snap.jpg', { type: 'image/jpeg' }), 'image', photoSecs);
      } else if (SNAP_VIDEO_TYPES.includes(f.type)) {
        if (f.size > SNAP_MAX_BYTES) throw friendly(`This video is ${(f.size / 1048576).toFixed(0)} MB. The limit is 25 MB.`);
        const url = URL.createObjectURL(f);
        const d = await videoLength(url).finally(() => URL.revokeObjectURL(url));
        if (d > SNAP_MAX_VIDEO_SECONDS + 0.5) throw friendly(`Snap videos can be up to ${SNAP_MAX_VIDEO_SECONDS} seconds. This one is ${Math.round(d)}s.`);
        accept(f, 'video', Math.max(1, Math.ceil(d)));
      } else throw friendly('This file format is not supported. Use JPG, PNG, WebP, MP4, WebM or MOV.');
    } catch (ex) { setErr(ex.friendly ? ex.message : snapError(ex)); }
  }

  async function toSend() {
    setStep('send'); setErr('');
    try { setFriends(await fetchSnapFriends()); } catch (e) { setErr(snapError(e)); setFriends([]); }
  }
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < 20 ? [...p, id] : p));

  async function send() {
    if (busy || sentRef.current || !picked.length) return;    // no double sends
    setBusy(true); setErr(''); setPct(0);
    try {
      const key = `${shot.file.name}:${shot.file.size}:${shot.url}`;
      if (uploaded.current.key !== key) uploaded.current = { path: null, key };
      if (!uploaded.current.path) uploaded.current.path = await uploadSnapFile(shot.file, { onProgress: setPct });
      await sendSnap({ recipients: picked, mediaType: shot.type, mediaPath: uploaded.current.path, filter,
                       caption: caption.trim() || null, durationSec: shot.type === 'image' ? photoSecs : shot.seconds, expiry });
      sentRef.current = true;
      nav('/snaps', { replace: true });
    } catch (e) { setErr(snapError(e)); setBusy(false); }
  }

  const strip = (
    <div className="filter-strip" role="listbox" aria-label="Filters">
      {FILTERS.map((f) => <button key={f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)} aria-label={`Filter ${f.name}`}>{f.name}</button>)}
    </div>
  );

  if (step === 'camera') {
    return (
      <div className="snap-cam">
        <div className="snap-cam-top"><Link to="/snaps" className="story-x" aria-label="Close">✕</Link>
          <button className="story-x" onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))} aria-label="Flip camera">⟲</button></div>
        {camErr ? <p className="snap-cam-err">{camErr}</p>
          : <video ref={videoRef} muted playsInline autoPlay style={{ filter: filterCss(filter), transform: facing === 'user' ? 'scaleX(-1)' : 'none' }} />}
        {recording && <div className="rec-pill">● {secs}s / {SNAP_MAX_VIDEO_SECONDS}s</div>}
        {err && <p className="snap-cam-err bottom" role="alert">{err}</p>}
        {strip}
        <div className="snap-cam-bar">
          <label className="snap-gallery">Gallery
            <input type="file" accept={[...SNAP_IMAGE_TYPES, ...SNAP_VIDEO_TYPES].join(',')} onChange={fromGallery} hidden /></label>
          <button className={`shutter ${recording ? 'rec' : ''}`} disabled={!!camErr}
            onClick={recording ? stopRecording : takePhoto}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={recording ? 'Stop recording' : 'Take photo'} />
          <button className="snap-gallery" onClick={recording ? stopRecording : startRecording} disabled={!!camErr}>{recording ? 'Stop' : '● Video'}</button>
        </div>
      </div>
    );
  }

  if (step === 'edit') {
    return (
      <div className="snap-cam edit">
        <div className="snap-cam-top"><button className="story-x" onClick={() => { setShot(null); setStep('camera'); }} aria-label="Retake">✕</button></div>
        {shot.type === 'image'
          ? <img src={shot.url} alt="Your snap" style={{ filter: filterCss(filter) }} />
          : <video src={shot.url} autoPlay loop playsInline muted controls style={{ filter: filterCss(filter) }} />}
        {strip}
        <div className="expiry-seg" role="group" aria-label="How long the snap lasts">
          <button className={expiry === 'once' ? 'on' : ''} onClick={() => setExpiry('once')}>View Once</button>
          <button className={expiry === '24h' ? 'on' : ''} onClick={() => setExpiry('24h')}>24 Hours</button>
        </div>
        <div className="snap-edit-bar">
          <input value={caption} maxLength={100} onChange={(e) => setCaption(e.target.value)} placeholder="Add a caption…" aria-label="Caption" />
          {shot.type === 'image' && (
            <select value={photoSecs} onChange={(e) => setPhotoSecs(Number(e.target.value))} aria-label="How long they can see it">
              {[3, 5, 8, 10].map((s) => <option key={s} value={s}>{s}s</option>)}</select>
          )}
          <button className="btn small-btn" onClick={toSend}>Send to…</button>
        </div>
      </div>
    );
  }

  return (
    <div className="page snap-page">
      <div className="row"><button className="link-btn" onClick={() => setStep('edit')} disabled={busy}>← Back</button><h1 className="grow">Send to</h1></div>
      {friends === null && <p className="muted">Loading friends…</p>}
      {friends?.length === 0 && <div className="empty"><h2>No snap friends yet</h2><p className="muted">You can send snaps to people who follow you and you follow back.</p></div>}
      {friends?.map((f) => (
        <label key={f.user_id} className={`snap-row pick ${picked.includes(f.user_id) ? 'on' : ''}`}>
          <Avatar profile={f} size={40} />
          <span className="snap-who"><b>{f.display_name}</b><small className="muted">@{f.username}</small></span>
          {f.streak > 0 && <span className={`streak ${f.streak_at_risk ? 'risk' : ''}`}>🔥 {f.streak}{f.streak_at_risk ? ' ⌛' : ''}</span>}
          <input type="checkbox" checked={picked.includes(f.user_id)} onChange={() => toggle(f.user_id)} disabled={busy} />
        </label>
      ))}
      {busy && <div className="progress" role="progressbar" aria-valuenow={Math.round(pct * 100)}><i style={{ width: `${Math.max(5, pct * 100)}%` }} /><span>{pct < 1 ? `Uploading ${Math.round(pct * 100)}%` : 'Sending…'}</span></div>}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" onClick={send} disabled={busy || !picked.length}>{busy ? 'Please wait…' : err ? 'Retry' : `Send${picked.length ? ` to ${picked.length}` : ''}`}</button>
    </div>
  );
}
