import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../shared/lib/supabase';
import { useAuth } from '../auth/AuthContext';

// 1:1 audio/video calls: WebRTC for media, call_signals rows + Realtime for setup.
const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
if (import.meta.env.VITE_TURN_URL) {
  ICE.push({ urls: import.meta.env.VITE_TURN_URL, username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL });
}
export const startCall = (detail) => window.dispatchEvent(new CustomEvent('start-call', { detail }));

// Wait (max 3s) so that one offer/answer already carries the network candidates.
const gathered = (pc) => new Promise((done) => {
  if (pc.iceGatheringState === 'complete') return done();
  pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && done());
  setTimeout(done, 3000);
});

export default function Calls() {
  const { user, profile } = useAuth();
  const [call, setCall] = useState(null);
  const [note, setNote] = useState('');
  const [off, setOff] = useState({ audio: false, video: false });
  const cur = useRef(null); // the live call, including its peer connection and tracks
  const local = useRef(null);
  const remote = useRef(null);

  const signal = (c, kind, data = {}) => supabase.from('call_signals')
    .insert({ call_id: c.id, conversation_id: c.cid, sender_id: user.id, recipient_id: c.peer, kind, data });

  const show = (patch) => { if (!cur.current) return; Object.assign(cur.current, patch); setCall({ ...cur.current }); };

  const finish = useCallback((message = '', tell = true) => {
    const c = cur.current;
    if (!c) return;
    cur.current = null;
    clearTimeout(c.timer);
    c.stream?.getTracks().forEach((t) => t.stop());
    c.pc?.close();
    setCall(null); setOff({ audio: false, video: false }); setNote(message);
    (async () => {
      if (tell) await signal(c, 'end');
      await supabase.from('call_signals').delete().match({ call_id: c.id, sender_id: user.id });
    })();
  }, [user.id]); // eslint-disable-line

  async function connect(c) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: c.video });
    if (cur.current !== c) { stream.getTracks().forEach((t) => t.stop()); return null; }
    const pc = new RTCPeerConnection({ iceServers: ICE });
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.ontrack = (e) => { c.remote = e.streams[0]; if (remote.current) remote.current.srcObject = c.remote; };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') { clearTimeout(c.timer); show({ status: 'live' }); }
      if (pc.connectionState === 'failed') finish('Call could not connect on this network.');
    };
    c.stream = stream; c.pc = pc;
    if (local.current) local.current.srcObject = stream;
    return pc;
  }

  const mediaError = (e) => finish(e?.name === 'NotAllowedError' ? 'Allow microphone and camera access to call.' : 'Could not start the call.');

  async function dial({ cid, peer, name, video }) {
    if (cur.current) return;
    const c = { id: crypto.randomUUID(), cid, peer, name, video, status: 'calling' };
    cur.current = c; setCall({ ...c }); setNote('');
    c.timer = setTimeout(() => finish('No answer.'), 45000);
    try {
      const pc = await connect(c);
      if (!pc) return;
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      if (cur.current !== c) return;
      const { error } = await signal(c, 'offer', { sdp: pc.localDescription.sdp, video, name: profile?.display_name });
      if (error) finish('You cannot call this person right now.', false);
    } catch (e) { mediaError(e); }
  }

  async function accept() {
    const c = cur.current;
    clearTimeout(c.timer);
    show({ status: 'connecting' });
    c.timer = setTimeout(() => finish('Call could not connect on this network.'), 30000);
    try {
      const pc = await connect(c);
      if (!pc) return;
      await pc.setRemoteDescription({ type: 'offer', sdp: c.offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      if (cur.current !== c) return;
      const { error } = await signal(c, 'answer', { sdp: pc.localDescription.sdp });
      if (error) finish('Could not answer the call.');
    } catch (e) { mediaError(e); }
  }

  useEffect(() => {
    const onStart = (e) => dial(e.detail);
    const onSignal = async ({ new: s }) => {
      const c = cur.current;
      if (s.kind === 'offer') {
        const next = { id: s.call_id, cid: s.conversation_id, peer: s.sender_id, name: s.data.name || 'Someone', video: !!s.data.video, offer: s.data.sdp, status: 'incoming' };
        if (c) return void (await signal(next, 'end'));
        cur.current = next; setCall({ ...next }); setNote('');
        next.timer = setTimeout(() => finish('Missed call.', false), 45000);
        navigator.vibrate?.([400, 200, 400]);
      } else if (c && c.id === s.call_id && c.peer === s.sender_id) {
        if (s.kind === 'end') finish('Call ended.', false);
        else if (s.kind === 'answer' && c.status === 'calling') {
          show({ status: 'connecting' });
          await c.pc.setRemoteDescription({ type: 'answer', sdp: s.data.sdp }).catch(() => finish('Could not connect.'));
        }
      }
    };
    const ch = supabase.channel('calls:' + user.id)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'call_signals', filter: `recipient_id=eq.${user.id}` }, onSignal)
      .subscribe();
    window.addEventListener('start-call', onStart);
    return () => { window.removeEventListener('start-call', onStart); supabase.removeChannel(ch); finish(); };
  }, [user.id, profile?.display_name]); // eslint-disable-line

  function toggle(kind) {
    const next = !off[kind];
    cur.current?.stream?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.enabled = !next; });
    setOff({ ...off, [kind]: next });
  }

  if (!call) return note ? <button className="call-note" onClick={() => setNote('')}>{note} ✕</button> : null;
  const label = { incoming: `Incoming ${call.video ? 'video' : 'audio'} call`, calling: 'Calling…', connecting: 'Connecting…', live: 'Connected' }[call.status];
  return (
    <div className="call" role="dialog" aria-label={label}>
      <video ref={(el) => { remote.current = el; if (el && cur.current?.remote && el.srcObject !== cur.current.remote) el.srcObject = cur.current.remote; }} autoPlay playsInline className="call-remote" />
      {call.video && <video ref={(el) => { local.current = el; if (el && cur.current?.stream && el.srcObject !== cur.current.stream) el.srcObject = cur.current.stream; }} autoPlay playsInline muted className="call-local" />}
      <div className="call-info"><h2>{call.name}</h2><p>{label}</p></div>
      <div className="call-btns">
        {call.status === 'incoming' ? (
          <><button className="btn" onClick={accept}>Accept</button><button className="btn call-end" onClick={() => finish()}>Decline</button></>
        ) : (
          <>
            <button className="btn" onClick={() => toggle('audio')}>{off.audio ? 'Unmute' : 'Mute'}</button>
            {call.video && <button className="btn" onClick={() => toggle('video')}>{off.video ? 'Camera on' : 'Camera off'}</button>}
            <button className="btn call-end" onClick={() => finish()}>End</button>
          </>
        )}
      </div>
    </div>
  );
}
