# Mr. Kivu on WhatsApp: setup

Mr. Kivu answers everyone on WhatsApp, and who you are comes from your number:

- **Staff** who linked their number: the same access they have in Kivu Daily (Administration sees everything), and they can book rides from the same chat.
- **Our drivers** (their phone on their driver record): their own balance, this week's payments, unpaid fines and their trips.
- **Car owners** (their phone on the owner record): their own cars and payouts.
- **Everyone else is a customer**: book a ride by chat, their trips (parents also see their Kivu Kids rides), the ride now, Home, and what Kivu Ride, Kivu Kids and Kivu Prestige are. Anything else goes to the Call Center (6023).

Nobody but linked staff ever reaches staff tools, and each person only ever sees their own data.

**Until rider booking is switched on** (`WHATSAPP_RIDERS`, below), only linked staff and the test numbers get this. Everyone else gets one friendly, cheeky hello a day, then the chat is left to the Call Center agents, who share the number. Setting `WHATSAPP_REPLY_UNKNOWN` to `0` turns the hello off.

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

## Riders booking by chat

1. "Mr. Kivu, I gotta get home" -> he answers like a friend and the booking runs on buttons: where to (saved Home, a place name, or a pin), the pickup (one tap to share the location), the car type with the fare estimate, which number the driver calls, then "Book it".
2. The booking is a normal Dispatch row ("WhatsApp", booked by "Mr. Kivu (WhatsApp)"), so the Call Center sees it on the Dispatch page and can cancel it.
3. Every minute (job `mr-kivu-whatsapp-tick`) he checks WhatsApp bookings and tells the rider: driver found (name, phone, car, plate, trip code), driver outside, trip done with the fare and a 1-5 star rating (2 stars or less asks what went wrong). After the first finished trip only, he asks them to get the app and mentions Kivu Kids and Kivu Prestige.
4. At most 2 rides on the way per number. Payment is cash or MoMo to the driver.

**Switching it on (secrets):**
- `WHATSAPP_RIDERS`: `test` (default) or `live`. In `test`, only the numbers in `WHATSAPP_TEST_NUMBERS` (digits, comma-separated, e.g. `250788123456`) can book, and their bookings go to the sandbox: a test driver plays the trip, nobody is sent. Everyone else keeps the once-a-day hello.
- `WHATSAPP_LIVE_NUMBERS`: digits, comma-separated. While `WHATSAPP_RIDERS` is `test`, these numbers book **real** rides (a real driver comes, the fare is paid); it wins over the test list. Remove the secret to go back to pretend rides.
- `MR_KIVU_PUBLIC_MODEL` (default `claude-haiku-5-5`), `MR_KIVU_PUBLIC_DAILY_LIMIT` (messages per number per day, default 40).
- Uses the existing `KIVURIDE_LIVE_API_KEY` / `KIVURIDE_API_KEY` (sandbox) and `NOTIFICATIONS_CRON_SECRET`.

## Costs and rules

- Replies to staff who write first are free: these are service conversations within 24 hours.
- Mr. Kivu writing first, such as a morning reminder, needs a template approved by Meta, and each one costs a small fee. That isn't built yet.
- Claude costs stay the same as asking in Kivu Daily, and each person's daily limit is shared between the app and WhatsApp.

## Not yet

- Voice notes need the `INTRON_API_KEY` secret (Intron turns Kinyarwanda, English and French speech into text; up to 2 minutes, 40 a day per number). Without it he asks people to type. He repeats what he heard, and a ride is still booked only by tapping the button.
- Booking Kivu Kids or Prestige rides here, and one-time codes for account changes: the Kivu Ride app has no route for a partner to do these yet.
- Receipts as PDF, live "2 minutes away" updates, MoMo payment links.

### Rides for later

Riders can say when ("tomorrow at 7") or tap **For later** before confirming: 10 minutes to 14 days ahead, up to 5 planned rides per number. The app looks for a driver 15 minutes before pickup. WhatsApp only lets us write within 24 hours of the rider's last message, so for rides further ahead Mr. Kivu asks them to send "hi" that day. In test mode a ride for later is booked and can be cancelled, but no test driver is ever assigned.
