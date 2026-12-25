# Setup guide

## Folders
| Folder | Kahan jayega |
|---|---|
| `main/` | Aapka Firebase: Admin Panel (`owner.html`) aur restaurant dashboard (`admin.html`) |
| `restaurant/` | Har restaurant ka apna Firebase: QR page (`index.html`), rules, indexes |
| `apps-script/` | Restaurant ki Google Sheet |
| `tests/` | Rules test |

CLI ek baar install karein: `npm install -g firebase-tools`, phir `firebase login`.

## A. Aapka (main) Firebase — ek baar
1. console.firebase.google.com par project banayein.
2. Authentication → Sign-in method → **Email/Password** ON.
3. Firestore Database → Create (region `asia-south1`, production mode).
4. Project settings → Your apps → Web app banayein → config `main/public/main-config.js` mein daalein.
5. Authentication → Users → apna admin user banayein. **UID** copy karein.
6. Firestore → collection `admins` → document ID = wahi UID → field `active` (boolean) `true`.
7. `cd main` → `firebase use --add` → `firebase deploy --only firestore:rules,hosting`
8. Admin Panel: `https://PROJECT.web.app/owner.html`, restaurant dashboard: `/admin.html`.

## B. Har naya restaurant
1. **Restaurant ke Google account** se Firebase project banayein. Steps A2, A3 karein aur Web app banakar config copy karein.
2. Authentication → Users → **apna admin email aur wahi admin password** wala user banayein. UID copy karein.
3. Firestore → collection `team` → document ID = UID → field `role` (string) = `admin`.
4. `restaurant/` folder ki copy banayein. `public/index.html` mein upar `CONFIG` bharein.
5. Us folder mein: `firebase use --add` → `firebase deploy --only firestore,hosting`
6. Indexes banne mein kuch minute lagte hain (Console → Firestore → Indexes mein "Enabled").
7. Admin Panel → **Add restaurant** → config paste karein → Save. Isse owner login, license aur settings ban jaate hain.
8. Restaurant `/admin.html` par login kare → Settings check karke Save → QR code print kare.

Password badalna ho to dono projects ke Authentication mein badlein (aapka aur restaurant ka).

## C. Google Sheet + Apps Script (restaurant ke Google account mein)
1. Nayi Google Sheet banayein. Uska ID (URL mein `/d/` ke baad) Admin Panel mein daalein.
2. Extensions → Apps Script. `Code.gs` paste karein aur upar `PROJECT_ID` bharein.
3. Project Settings → "Show appsscript.json" ON → file ka content `appsscript.json` se badlein.
4. Project Settings → Google Cloud Platform (GCP) Project → **Change project** → Firebase project ka *Project number* daalein.
5. Agar maange to Google Cloud Console mein OAuth consent screen bharein, aur publishing status **In production** rakhein. "Testing" mein authorization 7 din mein expire ho sakta hai.
6. Editor mein `setup` function Run karein → permissions Allow karein. Teen sheets aur hourly trigger ban jayenge.
7. Koi "Deploy as web app" **nahi** karna hai.

Ye account Firebase project ka Owner ya Editor hona chahiye. Bill Amount staff `Visit History` sheet mein bharega.

## D. Firebase Storage (optional)
OFF rahe to kuch nahi karna; chhota logo Firestore mein save hota hai. ON karna ho to:
1. Project ko Blaze plan par le jayein aur Storage → Get started.
2. `firebase deploy --only storage` (Firestore access ki permission maange to Allow).
3. Dashboard → Settings → "Use Firebase Storage" tick → logo dobara upload karein.

Abhi tool sirf logo upload karta hai. `feedback-images`, `gallery`, `documents`, `banners` ke liye rules tayyar hain, upload screen nahi hai.

## E. Testing
**Rules (computer par, Node aur Java 25+ chahiye):**
```
cd tests
npm install
npm test
```
Aakhir mein `failures 0` aana chahiye.

**Haath se checklist (test restaurant par):**
- [ ] QR page par 5 star feedback → Google review khule; dashboard par ginti 1 badhe.
- [ ] 2 star bina naam/mobile submit na ho; submit ke baad laal card aur alert aaye.
- [ ] Admin Panel mein QR off → page reload par "Feedback is closed". Wapas on karein.
- [ ] Expiry kal se pehle ki karein → form band, dashboard par purana data dikhe.
- [ ] Test period on, end date aaj → aaj chale, kal band.
- [ ] 11+ feedback → Next/Previous chalein.
- [ ] Naam aur mobile se search; From/To chunkar CSV.
- [ ] Share Online ki PNG mein mobile number na ho.
- [ ] Apps Script mein `syncFeedback` Run → Sheet mein data; dobara Run par duplicate na bane; same mobile par Total Visits badhe.
- [ ] Settings mein "staff" aur "How did you hear" untick → form se gayab.

## Jaanne wali baatein
- **Reads:** QR page khulne par 2 reads. Submit par 3 writes, aur Security Rules khud bhi kuch reads karte hain (license, settings, stats check), jo bill mein ginte hain.
- **Spam:** rules galat count rokte hain, lekin koi baar-baar sahi feedback bhej sakta hai. Zaroorat ho to Firebase App Check lagayein.
- **Admin aur data:** Admin Panel feedback aur stats nahi padh sakta. Lekin project ka Owner Firebase Console mein sab dekh sakta hai.
- **Delete:** feedback delete karne par stats ghatte hain, Sheet ki row nahi hatti.
- **Weekly view** mein wajah (reasons) ki ginti nahi dikhti; Monthly aur Lifetime mein dikhti hai.
- **Search** naam ke shuruaati akshar ya poore 10 digit mobile se hota hai.
