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
2. Authentication → Users → **apna admin email aur alag password** wala user banayein (har restaurant ke liye alag, aur aapke main login password se alag). Admin Panel Save karte waqt yahi maangega. UID copy karein.
3. Firestore → collection `team` → document ID = UID → field `role` (string) = `admin`.
4. `restaurant/` folder ki copy banayein. `public/index.html` mein upar `CONFIG` bharein.
5. Us folder mein: `firebase use --add` → `firebase deploy --only firestore,hosting`
6. Indexes banne mein kuch minute lagte hain (Console → Firestore → Indexes mein "Enabled").
7. Admin Panel → **Add restaurant** → config paste karein → Save. Isse owner login, license aur settings ban jaate hain.
8. Restaurant `/admin.html` par login kare → Settings check karke Save → QR code print kare.

Password badalna ho to dono projects ke Authentication mein badlein (aapka aur restaurant ka).

## C. Google Sheet (restaurant ke Google account mein)
1. Nayi Google Sheet → Extensions → Apps Script. `Code.gs` paste karke Save.
2. Upar `setup` chunkar **Run** → Allow. Execution log se **SECRET KEY** copy karein.
3. **Deploy → New deployment → Web app**. Execute as: **Me**. Who has access: **Anyone**. Deploy karke **/exec** wala link copy karein.
4. Admin Panel → restaurant → **Sheet web app link** aur **Sheet secret key** daalkar Save.
5. Restaurant owner dashboard kholega to naya feedback Sheet mein chala jayega.

Cloud project jodna ya consent screen banana zaroori nahi. Code badlein to **Deploy → Manage deployments → Edit → New version**. Bill Amount staff `Visit History` mein bharega.

## C2. Ek se zyada storage (Firebase badalna, nayi Sheet)

**Pehli baar, ye update lagane ke baad**
1. Main Firebase mein `main/firestore.rules` Publish karein (Storage list isi se chalegi).
2. Har restaurant project mein `restaurant/firestore.rules` Publish karein.

**Naya Firebase jodna**
1. Naye project par section B ke step 1-3, rules aur indexes karein. Admin user ka password us restaurant ke pehle project wala hi rakhein.
2. Admin Panel > Storage > Type "Firebase project" > config paste > Save.
3. Admin Panel > Restaurants > Edit > "read from" mein purane aur naye par tick, "write new feedback to" mein naya chunein.
4. Owner ka login password aur restaurant project wala admin password bharein > Save.
5. Manager dashboard par dobara login karega.

**Nayi Sheet:** section C ke step 1-3 > Storage mein "Google Sheet web app" add karein > restaurant Edit mein chunein > Save.
Nayi Sheet mein badalne ke baad ka hi feedback jata hai. Badalne se pehle dashboard ek baar khol lein.

**Yaad rakhein**
- Pehla project (jiska config restaurant form mein hai) kabhi delete na karein: login aur QR page usi se shuru hote hain.
- Owner ka password badlein to us restaurant ke har project mein aur main project mein same rakhein.
- Ek Firebase project ya Sheet ek hi restaurant ko milti hai.
- Jo storage kisi restaurant mein laga hai wo band ya delete nahi hota.

**Folder wala QR link:** restaurant form mein "Folder name" bharkar Save karein. Jo text dikhe use GitHub par `folder-name/index.html` (repo ke sabse upar) mein paste karein. Ye link GitHub Pages ke liye hai. Dashboard > Settings mein "QR page link" khali rakhein, warna wahi purana link dikhega.

## C3. QR stand designs (10x15 cm)
- Admin Panel mein restaurant add ya edit karte waqt "QR stand designs" mein jo design dene hain un par tick lagaiye, phir Save (purane restaurant ke edit mein uske project ka admin password maangega).
- Restaurant dashboard > QR code tab mein sirf tick wale design dikhte hain, har ek par Download (PNG, 1181x1772) aur Print.
- Kuch tick nahi kiya to pehle jaisa sirf simple QR dikhega.
- Koi naya rules publish nahi karna.

## C4. RestoFeed update
- Website: repo ke root ki `index.html`. Email, phone, social aur demo video `site-config.js` mein badaliye (GitHub par pencil button, phir Commit).
- **Har restaurant ke Firebase mein naye rules ek baar publish kijiye** (`restaurant/firestore.rules` poora copy karke Firestore > Rules > Publish). Iske bina Customers, Surprise aur table number kaam nahi karenge. Main Firebase ke rules nahi badle.
- Admin Panel: restaurant edit karke "Monthly report" aur "Table number QR codes" ka tick lagaiye.
- Restaurant Settings: birthday/anniversary message aur tables ki ginti.
- Phone par icon: Android Chrome mein dashboard kholiye > 3 dot > Add to Home screen. iPhone Safari mein Share > Add to Home Screen.
- WhatsApp offers bhejne se pehle (asli customer) QR form mein customer ki marzi wali line jodni hai.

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
- [ ] Dashboard kholein → Sheet mein data; page reload par duplicate na bane; same mobile par Total Visits badhe.
- [ ] Settings mein "staff" aur "How did you hear" untick → form se gayab.

## Jaanne wali baatein
- **Reads:** QR page khulne par 2 reads. Submit par 3 writes, aur Security Rules khud bhi kuch reads karte hain (license, settings, stats check), jo bill mein ginte hain.
- **Spam:** rules galat count rokte hain, lekin koi baar-baar sahi feedback bhej sakta hai. Zaroorat ho to Firebase App Check lagayein.
- **Admin aur data:** Admin Panel feedback aur stats nahi padh sakta. Lekin project ka Owner Firebase Console mein sab dekh sakta hai.
- **Delete:** feedback delete karne par stats ghatte hain, Sheet ki row nahi hatti.
- **Weekly view** mein wajah (reasons) ki ginti nahi dikhti; Monthly aur Lifetime mein dikhti hai.
- **Search** naam ke shuruaati akshar ya poore 10 digit mobile se hota hai.
