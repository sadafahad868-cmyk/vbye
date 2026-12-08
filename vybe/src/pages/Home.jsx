import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Composer from '../components/Composer';
import PostList from '../components/PostList';
import StoryTray from '../components/StoryTray';
import SnapsButton from '../components/SnapsButton';
import StreakCircle from '../components/StreakCircle';

function FeedEmpty() {
  const [name, setName] = useState('');
  const nav = useNavigate();
  function go(e) { e.preventDefault(); const u = name.trim().toLowerCase().replace(/^@/, ''); if (u) nav(`/u/${u}`); }
  return (
    <div className="empty">
      <h2>Your feed is quiet</h2>
      <p className="muted">Follow people to see their posts here. Know someone already? Open their profile by username.</p>
      <form className="comment-form" onSubmit={go}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="username" aria-label="Username" autoCapitalize="none" />
        <button className="btn small-btn">Open</button>
      </form>
    </div>
  );
}

export default function Home() {
  const [v, setV] = useState(0);
  return (
    <div className="page">
      <div className="row circle-head">
        <div className="grow"><h2>Your circle</h2><p className="muted small">Small moments, close friends.</p></div>
        <SnapsButton />
      </div>
      <StoryTray />
      <Composer onPosted={() => setV(v + 1)} />
      <StreakCircle />
      <div className="row"><h2 className="grow">From your circle</h2><span className="chip">Friends</span></div>
      <PostList key={v} mode="feed" empty={<FeedEmpty />} />
    </div>
  );
}
