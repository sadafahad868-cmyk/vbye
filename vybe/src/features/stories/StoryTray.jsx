import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Avatar from '../../shared/components/Avatar';
import { useAuth } from '../auth/AuthContext';
import { fetchTray, storyError } from './stories';
import './stories.css';

// Horizontal row above the feed: "Your story" first, then people with active stories.
// Gradient ring = unseen, muted ring = seen, green ring = close-friends story.
export default function StoryTray() {
  const auth = useAuth();
  const me = auth?.profile || null;
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let off = false;
    fetchTray().then((d) => { if (!off) setRows(d); }).catch((e) => { if (!off) { setErr(storyError(e)); setRows([]); } });
    return () => { off = true; };
  }, []);

  const mine = (rows || []).find((r) => r.is_me);
  const others = (rows || []).filter((r) => !r.is_me);
  const ring = (r) => (r.close_friends ? 'close' : r.has_unseen ? 'unseen' : 'seen');

  return (
    <div className="story-tray" aria-label="Stories">
      <div className="story-item">
        <Link to={mine ? `/stories/${mine.author_id}` : '/stories/new'} className={`story-ring ${mine ? 'seen own' : 'none'}`} aria-label={mine ? 'View your story' : 'Create a story'}>
          <Avatar profile={me || { display_name: 'You' }} size={58} />
        </Link>
        <Link to="/stories/new" className="story-plus" aria-label="Create story">+</Link>
        <span className="story-name">Your story</span>
      </div>
      {others.map((r) => (
        <Link key={r.author_id} to={`/stories/${r.author_id}`} className="story-item">
          <span className={`story-ring ${ring(r)}`}><Avatar profile={r} size={58} /></span>
          <span className="story-name">{r.username}</span>
        </Link>
      ))}
      {err && <span className="story-err" role="alert">{err}</span>}
    </div>
  );
}
