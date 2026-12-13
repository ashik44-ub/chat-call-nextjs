# ChatCall — MongoDB কানেক্ট করার ধাপ

এই প্রজেক্টে MongoDB কানেকশনের কোড তৈরি আছে। পাসওয়ার্ডসহ connection string zip-এর ভিতরে রাখা হয়নি — সেটা ডিপ্লয়মেন্টের environment variable-এ বসাতে হবে।

## Vercel-এ ডিপ্লয় করলে

1. Vercel-এ প্রজেক্ট খুলুন।
2. **Settings → Environment Variables**-এ যান।
3. এই দুটো variable যোগ করুন:
   - `MONGODB_URI` = আপনার MongoDB Atlas connection string
   - `JWT_SECRET` = লম্বা random secret (নিজে তৈরি করুন, কারও সঙ্গে শেয়ার করবেন না)
4. চাইলে `MONGODB_DB=chatcall` যোগ করুন। না দিলেও ডিফল্ট ডাটাবেসের নাম `chatcall` হবে।
5. **Deployments → Redeploy** করুন। Environment variable বদলালে redeploy না করলে নতুন সেটিং কার্যকর হবে না।

## MongoDB Atlas-এ

1. **Network Access**-এ ডিপ্লয়মেন্ট সার্ভারের IP allow করুন।
2. Vercel-এর IP নির্দিষ্ট নয়, তাই সাধারণত `0.0.0.0/0` allow করতে হয়। এতে যেকোনো IP থেকে কানেকশনের চেষ্টা করা যাবে, তবে সঠিক database username/password ছাড়া ঢোকা যাবে না। শক্তিশালী পাসওয়ার্ড ব্যবহার করুন।
3. Database user-এর ওই ডাটাবেসে read/write permission থাকতে হবে।

## নিজের কম্পিউটারে চালালে

1. `.env.example` ফাইলটি কপি করে `.env.local` নাম দিন।
2. `.env.local`-এ `MONGODB_URI` আর `JWT_SECRET` বসান।
3. তারপর চালান:

```bash
npm install
npm run dev
```

`.env.local` কখনো git-এ commit বা কারও কাছে পাঠাবেন না।

## কানেক্ট হয়েছে কিনা বুঝবেন যেভাবে

- `MONGODB_URI` না থাকলে অ্যাপ demo mode-এ চলবে এবং স্ক্রিনে নোটিশ দেখাবে; restart হলে ডাটা মুছে যাবে।
- `MONGODB_URI` ঠিকভাবে সেট থাকলে users, messages, calls আর typing ডাটা MongoDB-র `chatcall` ডাটাবেসে সেভ হবে।
- কানেকশন fail হলে প্রথমে Atlas **Network Access**, database user-এর পাসওয়ার্ড/permission, আর Vercel-এ redeploy হয়েছে কিনা চেক করুন।
