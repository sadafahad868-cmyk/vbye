import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import StoryViewer from '../components/StoryViewer';
import { useAuth } from '../features/auth/AuthContext';
import { fetchArchive, storyError } from '../lib/stories';
import '../stories.css';

export default function StoryArchive() {
  const { profile } = useAuth();
  const [rows, setRows] = useState(null);
  const [selected, setSelected] = useState(null);
  const [err, setErr] = useState('');

  async function load() {
    try {
      setRows(await fetchArchive(null, 100));
      setErr('');
    } catch (e) {
      setErr(storyError(e));
    }
  }
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (selected) {
    return (
      <StoryViewer
        stories={[selected]}
        author={profile}
        onClose={() => setSelected(null)}
        onEnd={() => setSelected(null)}
        onStoryDeleted={(id) => setRows((items) => items.filter((story) => story.id !== id))}
      />
    );
  }

  return (
    <div className="page">
      <div className="row"><h1 className="grow">Story archive</h1><Link className="link-btn" to="/settings">Settings</Link></div>
      <p className="muted small">Only you can see your expired stories. Open one to add it to a Highlight or delete it.</p>
      {err && <p className="error" role="alert">{err} <button className="link-btn" onClick={load}>Retry</button></p>}
      {rows === null && !err && <div className="skeleton short" aria-busy="true" />}
      {rows?.length === 0 && <div className="empty"><h2>No archived stories</h2><p className="muted">Stories appear here after they expire.</p></div>}
      {rows?.length > 0 && (
        <div className="story-archive">
          {rows.map((story) => (
            <button key={story.id} className="story-archive-item" onClick={() => setSelected(story)}>
              {story.media_type === 'image' && story.media_url
                ? <img src={story.media_url} alt="" loading="lazy" />
                : story.media_type === 'video' && story.thumb_url
                  ? <img src={story.thumb_url} alt="" loading="lazy" />
                  : <span className="story-archive-text">{story.text_body || 'Story'}</span>}
              <span>{new Date(story.created_at).toLocaleDateString()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
