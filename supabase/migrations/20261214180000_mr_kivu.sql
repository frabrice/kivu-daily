-- Mr. Kivu: the AI helper staff ask "how do I...?" questions.
-- Every question and answer is kept, with what it cost and the asker's
-- thumbs up or down, so the MD can see what people ask, which answers
-- were wrong, and add what is missing to the handbook.
-- The mr-kivu Edge Function writes the rows (service role); people only
-- read their own and rate them. The MD reads them all.

create table if not exists public.assistant_questions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  page text,
  question text not null,
  answer text,
  model text,
  input_tokens int,
  output_tokens int,
  cache_read_tokens int,
  cache_write_tokens int,
  failed text,
  rating smallint check (rating in (-1, 1)),
  rating_note text,
  created_at timestamptz not null default now()
);

create index if not exists assistant_questions_user_day on public.assistant_questions (user_id, created_at desc);
create index if not exists assistant_questions_day on public.assistant_questions (created_at desc);

alter table public.assistant_questions enable row level security;

drop policy if exists assistant_questions_read on public.assistant_questions;
create policy assistant_questions_read on public.assistant_questions for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'managing_director'));

-- Rating your own answers is the only change a person can make.
drop policy if exists assistant_questions_rate on public.assistant_questions;
create policy assistant_questions_rate on public.assistant_questions for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

revoke update on public.assistant_questions from authenticated;
grant select on public.assistant_questions to authenticated;
grant update (rating, rating_note) on public.assistant_questions to authenticated;
