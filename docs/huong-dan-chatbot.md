# Hướng dẫn bật Chatbot AI (Gemini) cho Pethy

Widget giao diện đã được gắn sẵn ở [`web/js/chatbot.js`](../web/js/chatbot.js) trên các trang công khai và khu chủ nuôi. Khi chưa cấu hình `CHATBOT_URL`, chatbot vẫn hoạt động ở chế độ **tra cứu nhanh dữ liệu phòng khám** (bảng giá, lịch bác sĩ, quy tắc đặt lịch, địa chỉ).

Để bật trả lời thông minh bằng **Google Gemini API** (gói miễn phí) mà **không lộ API key**:

## Bước 1: Lấy khóa Gemini API miễn phí
1. Truy cập Google AI Studio (`https://aistudio.google.com/apikey`), tạo API key mới.
2. **Không bao giờ** dán khóa này vào `web/js/config.js`.

## Bước 2: Triển khai proxy (chọn 1 trong 2 cách)

### Cách A: Dùng Supabase Edge Function (khuyên dùng — khớp sẵn CSP trong `web/_headers`)
```bash
supabase secrets set GEMINI_API_KEY="AIza..."
supabase functions deploy chatbot --no-verify-jwt
```
Sau đó mở [`web/js/config.js`](../web/js/config.js) và điền:
```js
CHATBOT_URL: "https://xxspygmpbbfzifiyulpr.supabase.co/functions/v1/chatbot"
```

### Cách B: Dùng Cloudflare Pages Function (nếu deploy bằng Cloudflare Pages)
1. Tệp [`functions/api/chatbot.js`](../functions/api/chatbot.js) đã được tạo sẵn.
2. Trên Cloudflare Dashboard → Pages → Settings → Environment variables, thêm:
   - `GEMINI_API_KEY` (Secret)
   - `SUPABASE_URL`: `https://xxspygmpbbfzifiyulpr.supabase.co`
   - `SUPABASE_ANON_KEY`: khóa anon trong `web/js/config.js`
3. Trong [`web/js/config.js`](../web/js/config.js), điền:
```js
CHATBOT_URL: "/api/chatbot"
```
(Cùng origin `'self'` nên không cần sửa CSP.)
