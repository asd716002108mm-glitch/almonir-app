# المنير

تطبيق ويب عربي لإدارة المنتجات والطلبات، مبني بتقنية Cloudflare Workers وD1.

## التشغيل المحلي

```bash
npm install
npx wrangler login
npm run dev
```

## إنشاء قاعدة البيانات والنشر

```bash
npx wrangler d1 create almonir_db
npm run db:migrate
npx wrangler secret put ADMIN_KEY
npm run deploy
```

استبدل قيمة `database_id` في `wrangler.jsonc` بمعرّف قاعدة D1 الذي يعيده أمر الإنشاء.
