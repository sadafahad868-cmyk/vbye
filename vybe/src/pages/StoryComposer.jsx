import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { resizeImage } from '../lib/image';
import {
  createStory, uploadStoryFile, removeStoryFiles, storyError,
  IMAGE_TYPES, VIDEO_TYPES, MAX_FILE_BYTES, MAX_VIDEO_SECONDS,
} from '../lib/stories';
import '../stories.css';

const BACKGROUNDS = ['#722F37', '#722F37,#C98289', '#211719,#722F37', '#302426,#C98289', '#C98289,#FFF1DC'];
const css = (b) => { const c = b.split(','); return c.length > 1 ? `linear-gradient(160deg, ${c[0]}, ${c[1]})` : c[0]; };

function readVideoMeta(url) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.playsInline = true;
    v.onloadedmetadata = () => resolve(v.duration);
    v.onerror = () => reject(new Error('This video cannot be read on this device.'));
    v.src = url;
  });
}
function videoThumb(url) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    v.onloadeddata = () => { v.currentTime = Math.min(0.2, (v.duration || 1) / 2); };
    v.onseeked = () => {
      const w = Math.min(540, v.videoWidth || 540); const h = Math.round(w * ((v.videoHeight || 960) / (v.videoWidth || 540)));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(v, 0, 0, w, h);
      c.toBlob((b) => resolve(b), 'image/jpeg', 0.8);
    };
    v.onerror = () => resolve(null);   // a story without a thumbnail is still valid
  });
}

export default function StoryComposer() {
  const nav = useNavigate();
  const [mode, setMode] = useState('media');           // media | text
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState('');
  const [seconds, setSeconds] = useState(5);
  const [text, setText] = useState('');
  const [bg, setBg] = useState(BACKGROUNDS[0]);
  const [audience, setAudience] = useState('everyone');
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState(0);
  const [step, setStep] = useState('');
  const [err, setErr] = useState('');
  const uploaded = useRef({ media: null, thumb: null, key: '' });   // survives Retry: no duplicate uploads
  const published = useRef(false);

  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);  // no leaked object URLs

  async function pick(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    setErr('');
    const isImg = IMAGE_TYPES.includes(f.type); const isVid = VIDEO_TYPES.includes(f.type);
    if (!isImg && !isVid) return setErr('This file format is not supported. Use JPG, PNG, WebP, MP4, WebM or MOV.');
    if (isVid && f.size > MAX_FILE_BYTES) return setErr(`This video is ${(f.size / 1048576).toFixed(0)} MB. The limit is 50 MB.`);
    const url = URL.createObjectURL(f);
    if (isVid) {
      try {
        const d = await readVideoMeta(url);
        if (d > MAX_VIDEO_SECONDS + 0.5) { URL.revokeObjectURL(url); return setErr(`Story videos can be up to ${MAX_VIDEO_SECONDS} seconds. This one is ${Math.round(d)}s.`); }
        setSeconds(Math.max(1, Math.min(MAX_VIDEO_SECONDS, Math.ceil(d))));
      } catch (ex) { URL.revokeObjectURL(url); return setErr(ex.message); }
    } else setSeconds(5);
    setFile(f); setPreview(url); uploaded.current = { media: null, thumb: null, key: '' };
  }

  async function publish() {
    if (busy || published.current) return;               // prevents double publish
    setErr(''); setBusy(true); setPct(0);
    try {
      let args;
      if (mode === 'text') {
        if (!text.trim()) throw Object.assign(new Error('Write something first.'), { friendly: true });
        args = { mediaType: 'text', text, background: bg, audience, durationMs: 5000 };
      } else {
        if (!file) throw Object.assign(new Error('Choose a photo or video first.'), { friendly: true });
        const isVid = VIDEO_TYPES.includes(file.type);
        const key = `${file.name}:${file.size}:${file.lastModified}`;
        if (uploaded.current.key !== key) uploaded.current = { media: null, thumb: null, key };
        if (!uploaded.current.media) {
          setStep(isVid ? 'Uploading video…' : 'Optimising photo…');
          // photos are compressed here (1080px wide, JPEG) – no fixed 2 MB limit, large originals are fine
          const body = isVid ? file : new File([await resizeImage(file, 1080, 0.85)], 'story.jpg', { type: 'image/jpeg' });
          setStep(isVid ? 'Uploading video…' : 'Uploading photo…');
          uploaded.current.media = await uploadStoryFile(body, { onProgress: setPct });
          if (isVid) {
            const tb = await videoThumb(preview);
            if (tb) uploaded.current.thumb = await uploadStoryFile(new File([tb], 'thumb.jpg', { type: 'image/jpeg' })).catch(() => null);
          }
        }
        args = { mediaType: isVid ? 'video' : 'image', mediaPath: uploaded.current.media, thumbPath: uploaded.current.thumb,
                 audience, durationMs: Math.round(seconds * 1000) };
      }
      setStep('Publishing…');
      await createStory(args);
      published.current = true;
      nav('/', { replace: true });
    } catch (e) {
      setErr(e?.friendly ? e.message : storyError(e));
      setBusy(false);
    }
  }

  async function discard() {
    // if an upload finished but publishing failed and the person leaves, do not keep an orphan file
    if (!published.current) await removeStoryFiles([uploaded.current.media, uploaded.current.thumb]).catch(() => {});
    nav(-1);
  }

  const isVideo = file && VIDEO_TYPES.includes(file.type);
  return (
    <div className="story-composer page">
      <div className="row">
        <h1 className="grow">New story</h1>
        <button className="link-btn" onClick={discard} disabled={busy}>Cancel</button>
      </div>
      <div className="seg" role="tablist">
        <button className={mode === 'media' ? 'on' : ''} onClick={() => setMode('media')} disabled={busy}>Photo / Video</button>
        <button className={mode === 'text' ? 'on' : ''} onClick={() => setMode('text')} disabled={busy}>Text</button>
      </div>

      {mode === 'media' ? (
        <div className="story-preview">
          {!preview && <p className="muted">Choose a photo or a video up to {MAX_VIDEO_SECONDS}s.</p>}
          {preview && (isVideo ? <video src={preview} controls playsInline muted /> : <img src={preview} alt="Story preview" />)}
        </div>
      ) : (
        <div className="story-preview text" style={{ background: css(bg) }}>
          <textarea value={text} maxLength={300} onChange={(e) => setText(e.target.value)} placeholder="Type your story…" aria-label="Story text" />
        </div>
      )}

      {mode === 'media' ? (
        <label className="btn ghost small-btn">{file ? 'Choose another' : 'Choose photo or video'}
          <input type="file" accept={[...IMAGE_TYPES, ...VIDEO_TYPES].join(',')} onChange={pick} hidden disabled={busy} /></label>
      ) : (
        <div className="bg-row">{BACKGROUNDS.map((b) => (
          <button key={b} className={`bg-dot ${bg === b ? 'on' : ''}`} style={{ background: css(b) }} onClick={() => setBg(b)} aria-label="Background colour" />))}</div>
      )}

      <label className="field">Who can see this
        <select value={audience} onChange={(e) => setAudience(e.target.value)} disabled={busy}>
          <option value="everyone">Everyone who can see my account</option>
          <option value="close_friends">Close friends only</option>
        </select>
      </label>

      {busy && <div className="progress" role="progressbar" aria-valuenow={Math.round(pct * 100)}><i style={{ width: `${Math.max(5, pct * 100)}%` }} /><span>{step} {pct > 0 && pct < 1 ? `${Math.round(pct * 100)}%` : ''}</span></div>}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="btn" onClick={publish} disabled={busy}>{busy ? 'Please wait…' : err ? 'Retry' : 'Share story'}</button>
      <p className="muted small">Stories disappear after 24 hours and stay in your private archive. Music, stickers and drawing arrive with the story editor.</p>
    </div>
  );
}
