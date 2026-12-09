# Mini ERP API

REST API ระบบ ERP ขนาดเล็กแบบ **หลายผู้เช่า (multi-tenant)** สำหรับสินค้า สต็อก ใบขาย ใบสั่งซื้อ และผู้ขาย
สร้างด้วย Next.js 16 (App Router) + Prisma 7 + PostgreSQL

- ทุก request ต้องแนบ API key (`Authorization: Bearer <key>`) และ key หนึ่งอันเป็นของ tenant เดียว
- ข้อมูลทุกตารางผูก `tenantId` — tenant หนึ่งมองไม่เห็นหรือแก้ข้อมูลของอีก tenant ไม่ได้
- ทุกการเปลี่ยนแปลงข้อมูลบันทึก audit log ใน transaction เดียวกัน
- สต็อกเปลี่ยนผ่าน `StockMovement` เสมอ (ขาย/รับ/ปรับยอด/คืน) ป้องกันขายเกินสต็อกแม้ส่งพร้อมกัน

## เริ่มต้นใช้งาน

ต้องมี Node.js 20.9+ และ Docker

```bash
npm install                 # ติดตั้ง และรัน prisma generate อัตโนมัติ
cp .env.example .env        # แล้วแก้รหัสผ่านใน .env (POSTGRES_PASSWORD และ DATABASE_URL ต้องตรงกัน)
docker compose up -d db     # เปิด Postgres 17
npm run db:migrate          # สร้างตาราง
npm run tenant:create       # สร้าง tenant ชื่อ DEFAULT
npm run key:create -- my-client "products:read,products:write" 90 DEFAULT
npm run dev                 # http://localhost:3000
```

`key:create` แสดง API key **ครั้งเดียว** ในฐานข้อมูลเก็บเฉพาะ hash (SHA-256)

ตรวจว่าระบบพร้อม:

```bash
curl http://localhost:3000/api/health
curl http://localhost:3000/api/products -H "Authorization: Bearer <key>"
```

## หน้าเว็บ (Portal)

เจ้าของ tenant สมัครและจัดการ key เองได้ที่ `/signup` → `/dashboard/keys`

- สมัครแล้วระบบสร้าง tenant ของคุณและ session (cookie httpOnly 7 วัน, เก็บเฉพาะ hash ในฐาน) รหัสผ่านเก็บด้วย scrypt ล็อกอินผิดเกิน 10 ครั้งใน 15 นาทีถูกจำกัด
- สร้าง key: เลือกชื่อ scope และอายุ (ค่าเริ่มต้น **90 วัน**) key แสดง **ครั้งเดียว**
- หมุน key: กดปุ่ม "หมุน key" ได้ key ใหม่ (ชื่อ/scope เดิม อายุเต็ม 90 วัน) ใช้ได้ทันที ส่วน key เก่ายังใช้ได้ตามช่อง "key เก่าใช้ได้อีก (ชม.)" (ค่าเริ่มต้น 24, ใส่ 0 = ตัดทันที) แล้วนำ key ใหม่ไปใส่ในเว็บที่ใช้งานเอง ระบบไม่ส่ง key ไปให้ที่ใด และไม่มี API ให้ key หมุนตัวเอง
- `/dashboard/alerts`: ดูและรับทราบแจ้งเตือนสต็อกต่ำ
- CLI สำหรับผู้ดูแล: `npm run key:rotate -- <id> [graceHours]`

### เตือน key ใกล้หมดอายุ

เมื่อ key เหลืออายุ **14 วันหรือน้อยกว่า** ทุก response จะมี header `X-API-Key-Expires-At` และ `X-API-Key-Expires-In-Days`
และหน้า `/dashboard/keys` ขึ้นป้ายเตือน (key ที่หมดอายุแล้วได้ `401`)

## จัดการ tenant และ API key (CLI)

| คำสั่ง | ความหมาย |
| --- | --- |
| `npm run tenant:create -- ACME "Acme Co."` | สร้าง tenant (รหัสเป็น A-Z, 0-9, `_`, `-`) |
| `npm run key:create -- <ชื่อ> "<scope,scope>" <วันหมดอายุ> <รหัส tenant>` | สร้าง key ใหม่ |
| `npm run key:list` | ดูรายการ key |
| `npm run key:revoke -- <id>` | ยกเลิก key |

## Endpoint และ scope

key ต้องมี scope ที่ตรงกับ endpoint ไม่เช่นนั้นได้ `403`

| Method | Path | Scope |
| --- | --- | --- |
| GET | `/api/health` | ไม่ต้องใช้ key |
| GET, POST | `/api/products` | `products:read`, `products:write` |
| GET, PATCH | `/api/products/{id}` | `products:read`, `products:write` |
| GET, POST | `/api/suppliers` | `suppliers:read`, `suppliers:write` |
| GET, PATCH | `/api/suppliers/{id}` | `suppliers:read`, `suppliers:write` |
| GET, POST | `/api/purchase-orders` | `purchase-orders:read`, `purchase-orders:write` |
| GET, PATCH | `/api/purchase-orders/{id}` | `purchase-orders:read`, `purchase-orders:write` (แก้ได้เฉพาะ DRAFT) |
| POST | `/api/purchase-orders/{id}/confirm` | `purchase-orders:confirm` |
| POST | `/api/purchase-orders/{id}/cancel` | `purchase-orders:cancel` (ก่อนรับของเท่านั้น) |
| POST | `/api/purchase-orders/{id}/receipts` | `receipts:write` |
| GET, POST | `/api/sales/orders` | `sales:read`, `sales:write` |
| GET | `/api/sales/orders/{id}` | `sales:read` |
| POST | `/api/sales/orders/{id}/cancel` | `sales:cancel` (คืนสต็อกให้) |
| POST | `/api/stock/receipts` | `receipts:write` |
| POST | `/api/stock/adjustments` | `stock:adjust` (ส่ง `delta` หรือ `newStock` อย่างใดอย่างหนึ่ง และ `note`) |
| GET | `/api/stock/movements` | `stock:read` |
| GET | `/api/reports/stock` | `reports:read` |
| GET | `/api/alerts/low-stock` | `alerts:read` (`?status=open|acknowledged|all`, ค่าเริ่มต้น open) |
| POST | `/api/alerts/low-stock/{id}/acknowledge` | `alerts:write` |
| GET | `/api/audit-logs` | `audit:read` |

รายการ (`GET` ที่เป็น list) รองรับ `?page=1&limit=20` (limit สูงสุด 100) และตัวกรองเฉพาะ endpoint เช่น `q`, `isActive`, `status`, `from`, `to`

### ตัวอย่าง

```bash
# สร้างสินค้า
curl -X POST http://localhost:3000/api/products \
  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \
  -d '{"sku":"A-1","name":"Widget","price":"19.90","reorderLevel":5}'

# รับสต็อกเข้า
curl -X POST http://localhost:3000/api/stock/receipts \
  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \
  -d '{"productId":"<id>","quantity":20}'

# ขายสินค้า
curl -X POST http://localhost:3000/api/sales/orders \
  -H "Authorization: Bearer <key>" -H "Content-Type: application/json" \
  -d '{"items":[{"productId":"<id>","quantity":2}]}'
```

### รูปแบบ response

- สำเร็จ: `{ "data": ... }` (list มี `pagination: { page, limit, total, totalPages }`)
- ผิดพลาด: `{ "error": "ข้อความ", "code": "NOT_FOUND" }`

| Status | `code` | ความหมาย |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | ข้อมูลไม่ถูกต้อง |
| 401 | `UNAUTHORIZED` | ไม่มี key, key ผิด/หมดอายุ/ถูกยกเลิก |
| 403 | `FORBIDDEN` | scope ไม่พอ หรือ tenant ถูกปิด |
| 404 | `NOT_FOUND` | ไม่พบ (รวมถึงข้อมูลของ tenant อื่น) |
| 409 | `CONFLICT` | ซ้ำ สถานะไม่ถูกต้อง หรือสต็อกไม่พอ |
| 429 | `RATE_LIMITED` | เกินโควตา ดู header `Retry-After` |

### Rate limit

จำกัดต่อ API key แบบ fixed window 1 นาที ค่าเริ่มต้น 60 คำขอ ปรับด้วย `RATE_LIMIT_PER_MINUTE`
ทุก response มี `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`
ตัวนับเก็บใน Postgres (ตาราง `RateLimitWindow`) จึงใช้ร่วมกันได้หลาย instance แลกกับการเขียนฐานข้อมูลหนึ่งครั้งต่อ request

### note ของใบขาย/ใบสั่งซื้อ

ระบบต่อบรรทัดประวัติท้าย `note` อัตโนมัติทุกครั้งที่ทำรายการ (สร้าง, แก้, ยืนยัน, รับของ, ยกเลิก) ในรูป
`[2026-12-09 13:42 UTC] <ชื่อ key>: <ทำอะไรไป>` ข้อความที่ผู้ใช้กรอกไว้ไม่ถูกเขียนทับ
การ `PATCH` `note` ของใบสั่งซื้อจึงเป็นการ **ต่อท้าย** ไม่ใช่แทนที่

### แจ้งเตือนสต็อกต่ำ

สินค้าที่ตั้ง `reorderLevel` มากกว่า 0 เมื่อสต็อกลดถึงหรือต่ำกว่าระดับนั้น (ขาย, ปรับยอด) ระบบเปิด alert หนึ่งรายการต่อสินค้า (ไม่ซ้ำแม้ขายพร้อมกัน)
alert ปิดเองเมื่อสต็อกกลับมาสูงกว่าระดับ (รับของ คืนของ ปรับขึ้น) หรือปิดด้วยการรับทราบ

### เลขเอกสาร

ใบขาย `SO-YYYYMM-0001` และใบสั่งซื้อ `PO-YYYYMM-0001` เรียงต่อเนื่องต่อ tenant ต่อเดือน (ใช้เวลา UTC)

## การพัฒนา

```bash
npm test            # vitest กับ Postgres จริง
npm run typecheck   # ตรวจ type (รัน next typegen ก่อน)
npm run lint
npm run build
```

เทสต์สร้างและใช้ฐานข้อมูล `<ชื่อฐานใน DATABASE_URL>_test` (เช่น `mini_erp_test`) เอง และ **ปฏิเสธการรัน** ถ้าชื่อฐานไม่ลงท้ายด้วย `_test` เพื่อกันเขียนทับข้อมูลจริง
กำหนดเองได้ด้วย `TEST_DATABASE_URL`

เปลี่ยน schema: แก้ `prisma/schema.prisma` แล้วรัน `npx prisma migrate dev --name <ชื่อ>`

CI (GitHub Actions) รัน type check, lint, เทสต์ และ build ทุกครั้งที่ push

### ข้อควรรู้บน Windows

- `npm run dev` อาจล้มด้วย `EPERM ... rename ... .next/dev` ถ้าโปรแกรมอื่น (เช่น antivirus) ล็อกไฟล์ใน `.next` — ลองยกเว้นโฟลเดอร์ `.next` หรือใช้ `npm run build && npm start`
- ถ้า `vitest` แจ้ง `Cannot find native binding` ให้รัน `npm i --no-save @rolldown/binding-win32-x64-msvc@<เวอร์ชันเดียวกับ rolldown>` (บั๊ก optional dependency ของ npm)
- `package-lock.json` สร้างด้วย Linux ให้มีแพ็กเกจ native ครบทุกแพลตฟอร์ม ถ้าต้องสร้างใหม่ให้รัน `npm install --package-lock-only` บน Linux/WSL/Docker แทนการรันบน Windows ตรงๆ ไม่เช่นนั้น `npm ci` บน CI อาจล้มด้วย `Missing: ... from lock file`
