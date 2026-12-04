import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import StoryViewer from '../components/StoryViewer';
import { fetchHighlightStories, fetchTray, fetchUserStories, storyError } from '../lib/stories';
import '../stories.css';

// /stories/:userId  = someone's active stories.   /highlights/:highlightId = a highlight.
export default function StoryPage() {
  const { userId, highlightId } = useParams();
  const nav = useNavigate();
  const [st, setSt] = useState({ status: 'loading' });
  const [order, setOrder] = useState([]);

  const close = useCallback(() => (window.history.state?.idx > 0 ? nav(-1) : nav('/')), [nav]);

  useEffect(() => {
    let off = false;
    setSt({ status: 'loading' });
    (async () => {
      try {
        const rows = highlightId ? await fetchHighlightStories(highlightId) : await fetchUserStories(userId);
        if (off) return;
        if (!rows.length) return setSt({ status: 'empty' });
        const { data: author } = await supabase.from('profiles').select('id,username,display_name,avatar_url').eq('id', rows[0].author_id).maybeSingle();
        if (!off) setSt({ status: 'ready', rows, author });
      } catch (e) { if (!off) setSt({ status: 'error', msg: storyError(e) }); }
    })();
    return () => { off = true; };
  }, [userId, highlightId]);

  useEffect(() => {
    if (highlightId) return;
    fetchTray().then((t) => setOrder(t.filter((r) => !r.is_me).map((r) => r.author_id))).catch(() => {});
  }, [highlightId]);

  // when one person's stories finish, continue with the next person in the tray
  const onEnd = useCallback(() => {
    const i = order.indexOf(userId);
    const nextUser = i >= 0 ? order[i + 1] : order[0];
    if (!highlightId && nextUser && nextUser !== userId) nav(`/stories/${nextUser}`, { replace: true });
    else close();
  }, [order, userId, highlightId, nav, close]);

  if (st.status === 'loading') return <div className="story-viewer center"><span className="muted">Loading…</span></div>;
  if (st.status !== 'ready') {
    return (
      <div className="story-viewer center">
        <p>{st.status === 'empty' ? 'No stories to show. They may have expired or are not shared with you.' : st.msg}</p>
        <button className="btn" onClick={close}>Back</button>
      </div>
    );
  }
  return <StoryViewer key={userId || highlightId} stories={st.rows} author={st.author} onClose={close} onEnd={onEnd} />;
}
