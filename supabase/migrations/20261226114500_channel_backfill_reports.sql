update public.observations
set channel_posted_at = null
where status = 'accepted'
  and channel_posted_at = received_at;
