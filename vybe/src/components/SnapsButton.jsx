import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchSnapInbox, snapError } from '../lib/snaps';
import '../snaps.css';

// Small entry point for Home: shows how many unopened snaps are waiting.
export default function SnapsButton() {
  const [n, setN] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    fetchSnapInbox()
      .then((d) => { if (!off) { setN(d.length); setErr(''); } })
      .catch((e) => { if (!off) setErr(snapError(e)); });
    return () => { off = true; };
  }, []);
  return (
    <>
      <Link to="/snaps" className="snaps-btn" aria-label="Snaps">📸 Snaps{n > 0 && <b className="badge">{n}</b>}</Link>
      {err && <span className="snaps-err" role="alert">{err}</span>}
    </>
  );
}
