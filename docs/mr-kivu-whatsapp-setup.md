# Mr. Kivu on WhatsApp: setup

Mr. Kivu answers Kivu Ride staff on WhatsApp, with the same access each person has in Kivu Daily. Anyone else (riders, drivers, unknown numbers) gets one friendly, cheeky hello a day: no clearance for staff things, the Call Center will reply right here, or call 6023 / use the app. After that the chat is left to the Call Center agents, who share the number. Setting `WHATSAPP_REPLY_UNKNOWN` to `0` turns the hello off.

## How it works

1. Someone writes to Mr. Kivu's WhatsApp number.
2. Meta forwards the message to the `mr-kivu-whatsapp` function in Supabase.
3. If the number is linked to a staff member, the function asks the real Mr. Kivu *as that person*. It uses a short sign-in that lasts 10 minutes and is removed right after, so he sees only what that person may see. The daily question limit applies, and every question appears on the Mr. Kivu answers page under "WhatsApp".
4. The answer comes back on WhatsApp. Page links become full web links, and PDFs and Excel files he makes arrive as WhatsApp documents. Forms (new driver, new car) still have to be saved in Kivu Daily.

**Linking a number.** In Kivu Daily, open Mr. Kivu and tap the 💬 button. Tap "Get my link code", then send `LINK 123456` from your phone. The code works for 15 minutes. You can unlink at any time from the same place.

## What Administration sets up (once)

1. **Meta Business account.** Kivu Ride Ltd already has one. Make sure it is *verified* (Business settings → Security centre).
2. **A phone number for Mr. Kivu.** For now this is the Call Center's WhatsApp Business number (0799 526 171). When you add it, choose to connect the existing **WhatsApp Business app** number ("coexistence"), so the agents keep using the app on their phone and chats stay as they are. Don't move the number fully to the Cloud API, or the app on the phone stops working. To try things first without touching that number, use the free **test number** on the API Setup page and add your own phone as a recipient.
3. **The WhatsApp app at developers.facebook.com.** My Apps → Create app → "Business" → add **WhatsApp**. Then:
   - In WhatsApp → API Setup, add the phone number and verify it by SMS.
   - Note the **Phone number ID**.
   - In App settings → Basic, note the **App secret**.
4. **A permanent token.** In Business settings → Users → System users, add a system user (Admin). Assign it the app and the WhatsApp account, then generate a token with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions. The temporary token on the API Setup page expires after 24 hours, so don't use it.
5. **Secrets in Supabase.** Project → Edge Functions → Secrets:
   - `WHATSAPP_TOKEN`: the permanent token
   - `WHATSAPP_PHONE_NUMBER_ID`: the Phone number ID
   - `WHATSAPP_APP_SECRET`: the App secret
   - `WHATSAPP_VERIFY_TOKEN`: any long random word you choose
   - `WHATSAPP_NUMBER`: Mr. Kivu's number in digits only, e.g. `250788000000`
6. **The webhook.** In the WhatsApp app → Configuration → Webhook:
   - Callback URL: `https://nwpsfsxuiugtgpgjffnt.supabase.co/functions/v1/mr-kivu-whatsapp`
   - Verify token: the same word as `WHATSAPP_VERIFY_TOKEN`
   - Then subscribe to the **messages** field.
7. **Go live.** Switch the app from Development to Live mode, and add a display name and profile photo (the Kivu Ride logo) for the number.

## Costs and rules

- Replies to staff who write first are free: these are service conversations within 24 hours.
- Mr. Kivu writing first, such as a morning reminder, needs a template approved by Meta, and each one costs a small fee. That isn't built yet.
- Claude costs stay the same as asking in Kivu Daily, and each person's daily limit is shared between the app and WhatsApp.

## Not yet

- Voice notes. He asks people to type instead.
- Riders and drivers. This version is for the team only; booking for riders would be a separate project.
