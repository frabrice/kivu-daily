# Mr. Kivu's handbook

Mr. Kivu (the "Ask Mr. Kivu" button in Kivu Daily) answers only from these chapters. When he answers something wrong or says he doesn't know, fix or add it here.

1. Edit the chapter (files are read in name order; this README is skipped).
2. Build: `node scripts/build-mr-kivu-handbook.mjs`
3. Deploy: `npx supabase functions deploy mr-kivu`

Questions, answers and thumbs up/down are kept in the `assistant_questions` table. A thumbs down is the first place to look for what to fix.
