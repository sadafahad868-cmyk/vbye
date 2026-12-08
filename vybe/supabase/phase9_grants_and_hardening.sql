-- VYBE Phase 9: grants and hardening.
-- Run after phase2.sql, phase3.sql, and phase4_to_8.sql.
-- Trigger functions are not API endpoints. Revoke direct invocation privileges;
-- existing triggers continue to execute them as part of their table operations.

revoke all on function public.touch_updated_at()
  from public, anon, authenticated;
revoke all on function public.handle_new_user()
  from public, anon, authenticated;
revoke all on function public.limit_rate()
  from public, anon, authenticated;
revoke all on function public.follows_force_status()
  from public, anon, authenticated;
revoke all on function public.check_theme()
  from public, anon, authenticated;
revoke all on function public.messages_guard()
  from public, anon, authenticated;
revoke all on function public.messages_after_insert()
  from public, anon, authenticated;
revoke all on function public.trg_follow_notify()
  from public, anon, authenticated;
revoke all on function public.trg_post_like_notify()
  from public, anon, authenticated;
revoke all on function public.trg_comment_notify()
  from public, anon, authenticated;
revoke all on function public.trg_reel_like_notify()
  from public, anon, authenticated;
revoke all on function public.trg_reel_comment_notify()
  from public, anon, authenticated;
revoke all on function public.trg_invite_notify()
  from public, anon, authenticated;

-- Keep the private notification writer inaccessible to API roles. This is
-- repeated here so the final grants migration remains safe to re-run alone.
revoke all on function public.notify(uuid, uuid, text, uuid)
  from public, anon, authenticated;
