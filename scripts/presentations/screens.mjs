// Pictures of the Kivu Ride app designs (public/ui-screens) for the slides.
//   node scripts/presentations/screens.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch, pool } from './chrome.mjs';

const LIST = `RideOptions RideOnWay RideCode RideReceipt RideLater
PrestigeHome PrestigeMembers PrestigeAddMember PrestigeReports PrestigeGuest PrestigeGuestConfirm PrestigeGuestSMS PrestigeGuestLive PrestigeGuestDone
KidsHome KidsRequest KidsSchedule KidsLive KidsDone KidsTerms KidsRepeat
SchoolToday SchoolStudents SchoolRide SchoolHistory SchoolStudent DriverKidsJob DriverKidsCode DriverKidsEnd
OwnerHome OwnerCars OwnerCar OwnerCarMoney OwnerCarDrivers OwnerMonth OwnerAnalytics OwnerAlerts OwnerCarsMap OwnerCarFines`.split(/\s+/);
const out = resolve('public/presentations/img/app');
mkdirSync(out, { recursive: true });
const b = await launch();
await pool(LIST, 6, async (id) => {
  const p = await b.page(390, 844, 2);
  await p.goto(pathToFileURL(resolve(`public/ui-screens/${id}.html`)).href);
  // Sales copies: Kivu Explore is not announced, and every car is electric.
  await p.evaluate(`(() => { const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) n.data = n.data.replace(/Kivu Explore trips?/g, 'booked trip').replace(/Toyota Corolla|Suzuki Dzire/g, 'Geely electric'); })()`);
  const shot = (await p.shot({ quality: 90 })).toString('base64');
  // The phone's status strip, in the screen's own top colour, so the design is not cut by the rounded corners.
  const url = await p.evaluate(`(async () => { const i = new Image(); i.src = 'data:image/jpeg;base64,${shot}'; await i.decode(); const c = document.createElement('canvas'); c.width = 615; c.height = 1400; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; const k = 615 / i.width; x.drawImage(i, 0, 1400 - i.height * k, 615, i.height * k); const t = x.getImageData(307, 1400 - Math.floor(i.height * k) + 2, 1, 1).data; x.fillStyle = 'rgb(' + t[0] + ',' + t[1] + ',' + t[2] + ')'; x.fillRect(0, 0, 615, 1402 - i.height * k); return c.toDataURL('image/jpeg', 0.86); })()`);
  writeFileSync(`${out}/${id}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
  await p.close();
});
await b.close();
console.log(LIST.length, 'screens');
