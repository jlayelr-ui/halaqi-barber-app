# حلاقي (Halaqi) — نظام طابور الحلاقة المباشر

تطبيق ويب تقدمي (**PWA**) مبني بـ **React + TypeScript + Vite + Tailwind CSS + Supabase Realtime** لإدارة طابور صالونات الحلاقة، حجز الزبائن، رموز QR الحقيقية، والإشعارات الفورية.

## إعداد قاعدة البيانات (Supabase)

1. أنشئ مشروعاً في Supabase ثم افتح **SQL Editor**.
2. الصق كامل محتوى ملف [`schema.sql`](./schema.sql) (أو [`supabase/schema.sql`](./supabase/schema.sql)) وشغّله.
   - السكربت **آمن لإعادة التشغيل** (idempotent) ويتضمن صلاحيات `GRANT` للأدوار `anon` و`authenticated` و`book_appointment` الذرية وتفعيل Realtime و`REPLICA IDENTITY FULL`.
   - يُنشئ بيانات أولية لصالون **صالون الأناقة** برقم `0912345678`.

## متغيرات البيئة (Environment Variables)

انسخ `.env.example` إلى `.env` (أو أضفها في إعدادات مشروع **Vercel**):

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY
```

يدعم التطبيق أيضاً `VITE_SUPABASE_PUBLISHABLE_KEY` كبديل لـ `VITE_SUPABASE_ANON_KEY`.

## التشغيل المحلي والبناء

```bash
npm install
npm run dev      # تطوير محلي
npm run lint     # فحص Oxlint
npm run build    # فحص TypeScript + بناء الإنتاج
```

> عند عدم ضبط متغيرات Supabase يعمل التطبيق تلقائياً في **وضع المعاينة المحلية**.
