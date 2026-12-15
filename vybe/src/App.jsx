import { Route, Routes } from 'react-router-dom';
import { supabaseReady } from './shared/lib/supabase';
import { Protected, PublicOnly } from './features/auth/Guards';
import Shell from './shared/components/Shell';
import Login from './features/auth/Login';
import Signup from './features/auth/Signup';
import ForgotPassword from './features/auth/ForgotPassword';
import ResetPassword from './features/auth/ResetPassword';
import Home from './features/posts/Home';
import Profile, { MyProfileRedirect } from './features/profile/Profile';
import EditProfile from './features/profile/EditProfile';
import Settings from './features/settings/Settings';
import Pending from './features/auth/Pending';
import FollowList from './features/profile/FollowList';
import Requests from './features/chat/Requests';
import BlockedAccounts from './features/profile/BlockedAccounts';
import Saved from './features/posts/Saved';
import PostPage from './features/posts/PostPage';
import ChatList from './features/chat/ChatList';
import NewChat from './features/chat/NewChat';
import ChatRoom from './features/chat/ChatRoom';
import ReelsFeed, { SingleReel, TagReels } from './features/reels/ReelsFeed';
import ReelUpload from './features/reels/ReelUpload';
import Explore from './features/posts/Explore';
import Notifications from './features/chat/Notifications';
import ThemeStudio from './features/settings/ThemeStudio';
import Store from './features/settings/Store';
import Admin from './features/settings/Admin';
import StoryPage from './features/stories/StoryPage';
import StoryComposer from './features/stories/StoryComposer';
import StoryArchive from './features/stories/StoryArchive';
import SnapInbox from './features/snaps/SnapInbox';
import SnapCamera from './features/snaps/SnapCamera';
import Streaks from './features/snaps/Streaks';

function Setup() {
  return (
    <div className="empty">
      <h2>Setup needed</h2>
      <p className="muted">Create a <code>.env</code> file with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, then restart <code>npm run dev</code>.</p>
    </div>
  );
}
const P = (el) => <Protected>{el}</Protected>;

export default function App() {
  if (!supabaseReady) return <Setup />;
  return (
    <Routes>
      <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
      <Route path="/signup" element={<PublicOnly><Signup /></PublicOnly>} />
      <Route path="/forgot-password" element={<PublicOnly><ForgotPassword /></PublicOnly>} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route element={<Shell />}>
        {/* Public links. Private content stays hidden by database rules. */}
        <Route path="/u/:username" element={<Profile />} />
        <Route path="/u/:username/followers" element={<FollowList kind="followers" />} />
        <Route path="/u/:username/following" element={<FollowList kind="following" />} />
        <Route path="/post/:id" element={<PostPage />} />
        <Route path="/reel/:id" element={P(<SingleReel />)} />
        <Route path="/tag/:tag" element={P(<TagReels />)} />
        <Route path="/" element={P(<Home />)} />
        <Route path="/explore" element={P(<Explore />)} />
        <Route path="/reels" element={P(<ReelsFeed />)} />
        <Route path="/reels/new" element={P(<ReelUpload />)} />
        <Route path="/stories/archive" element={P(<StoryArchive />)} />
        <Route path="/stories/new" element={P(<StoryComposer />)} />
        <Route path="/stories/:userId" element={P(<StoryPage />)} />
        <Route path="/highlights/:highlightId" element={P(<StoryPage />)} />
        <Route path="/snaps" element={P(<SnapInbox />)} />
        <Route path="/snaps/camera" element={P(<SnapCamera />)} />
        <Route path="/streaks" element={P(<Streaks />)} />
        <Route path="/chats" element={P(<ChatList />)} />
        <Route path="/chats/new" element={P(<NewChat />)} />
        <Route path="/chats/:id" element={P(<ChatRoom />)} />
        <Route path="/notifications" element={P(<Notifications />)} />
        <Route path="/profile" element={P(<MyProfileRedirect />)} />
        <Route path="/profile/edit" element={P(<EditProfile />)} />
        <Route path="/studio" element={P(<ThemeStudio />)} />
        <Route path="/store" element={P(<Store />)} />
        <Route path="/settings" element={P(<Settings />)} />
        <Route path="/settings/blocked" element={P(<BlockedAccounts />)} />
        <Route path="/requests" element={P(<Requests />)} />
        <Route path="/saved" element={P(<Saved />)} />
        <Route path="/admin" element={P(<Admin />)} />
        <Route path="*" element={<Pending title="Page not found" phase={0} note="This page does not exist." />} />
      </Route>
    </Routes>
  );
}
