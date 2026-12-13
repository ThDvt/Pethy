// Supabase Edge Function: proxy an toàn gọi Gemini API cho chatbot Pethy.
// Triển khai: supabase functions deploy chatbot
// Đặt secret: supabase secrets set GEMINI_API_KEY=... ALLOWED_ORIGIN=https://pethy.bo3tuoi1999.workers.dev

const cors = (origin: string, allowed: string) => ({
  'Access-Control-Allow-Origin': !allowed || allowed === '*' ? '*' : (origin === allowed ? origin : allowed),
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, apikey',
  'Content-Type': 'application/json; charset=utf-8'
});

const GIOI_HAN = new Map<string, { dem: number; het: number }>();
function choPhep(ip: string): boolean {
  const now = Date.now(), o = GIOI_HAN.get(ip);
  if (!o || now > o.het) { GIOI_HAN.set(ip, { dem: 1, het: now + 60_000 }); return true; }
  if (o.dem >= 15) return false;
  o.dem++; return true;
}

async function layNguCanh(supabaseUrl: string, anonKey: string): Promise<{ bat: boolean; text: string }> {
  if (!supabaseUrl || !anonKey) return { bat: true, text: '' };
  const h = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };
  const doc = async (path: string) => {
    try {
      const r = await fetch(`${supabaseUrl}/rest/v1/${path}`, { headers: h });
      return r.ok ? await r.json() : [];
    } catch { return []; }
  };
  const [dv, bs, bv, ch] = await Promise.all([
    doc('dich_vu?select=ten,loai,gia,mo_ta&dang_ap_dung=eq.true&order=ten'),
    doc('bac_si_cong_khai?select=ho_ten,chuyen_mon,lich_lam_viec&order=ho_ten'),
    doc('bai_viet?select=tieu_de,tom_tat&trang_thai=eq.da_dang&order=ngay_dang.desc&limit=5'),
    doc('cau_hinh?select=khoa,gia_tri&khoa=in.(chatbot_bat,chatbot_ghi_chu)')
  ]);
  const cfg = Object.fromEntries((ch || []).map((x: any) => [x.khoa, x.gia_tri]));
  if (cfg.chatbot_bat === 'false') return { bat: false, text: '' };

  const THU = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const dsDv = (dv || []).map((x: any) => `- ${x.ten} (${x.loai}): ${Number(x.gia).toLocaleString('vi-VN')} đ${x.mo_ta ? ' — ' + x.mo_ta : ''}`).join('\n');
  const dsBs = (bs || []).map((x: any) => {
    const ca = (x.lich_lam_viec || []).map((l: any) => `${THU[l.thu] || l.thu} (${l.tu}-${l.den})`).join(', ');
    return `- Bs. ${x.ho_ten}${x.chuyen_mon ? ' (' + x.chuyen_mon + ')' : ''}: ${ca || 'Liên hệ phòng khám'}`;
  }).join('\n');
  const dsBv = (bv || []).map((x: any) => `- ${x.tieu_de}${x.tom_tat ? ': ' + x.tom_tat : ''}`).join('\n');
  const ghiChu = (cfg.chatbot_ghi_chu || '').trim();
  const text = [
    'THÔNG TIN PHÒNG KHÁM THÚ Y PETHY:',
    '- Địa chỉ: Yên Vinh, Quang Minh, Hà Nội | Điện thoại: 0961 143 105 | Giờ mở cửa: 08:00 - 17:00 hằng ngày.',
    '- Quy tắc đặt lịch: đặt trước tối thiểu 2 giờ, tối đa 30 ngày, mỗi chủ nuôi tối đa 5 lịch đang chờ; đổi/hủy trước giờ hẹn tối thiểu 2 giờ.',
    ghiChu ? `GHI CHÚ MỚI NHẤT TỪ QUẢN TRỊ PHÒNG KHÁM:\n${ghiChu}` : '',
    dsDv ? `DỊCH VỤ & BẢNG GIÁ:\n${dsDv}` : '',
    dsBs ? `ĐỘI NGŨ BÁC SĨ & LỊCH LÀM VIỆC:\n${dsBs}` : '',
    dsBv ? `BÀI VIẾT MỚI TRÊN GÓC THÚ Y:\n${dsBv}` : ''
  ].filter(Boolean).join('\n\n');
  return { bat: true, text };
}

Deno.serve(async (req) => {
  const allowed = Deno.env.get('ALLOWED_ORIGIN') || '*';
  const origin = req.headers.get('origin') || '';
  const headers = cors(origin, allowed);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers });

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';
  if (!choPhep(ip)) return new Response(JSON.stringify({ error: 'Bạn hỏi quá nhanh, vui lòng chờ một lát.' }), { status: 429, headers });

  const apiKey = Deno.env.get('GEMINI_API_KEY');
  if (!apiKey) return new Response(JSON.stringify({ error: 'Chưa cấu hình GEMINI_API_KEY.' }), { status: 500, headers });

  let body: any;
  try { body = await req.json(); } catch { return new Response(JSON.stringify({ error: 'Dữ liệu không hợp lệ.' }), { status: 400, headers }); }

  const raw = Array.isArray(body?.messages) ? body.messages.slice(-8) : [];
  const contents = raw
    .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .map((m: any) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text.trim().slice(0, 500) }] }));
  if (!contents.length || contents[contents.length - 1].role !== 'user') {
    return new Response(JSON.stringify({ error: 'Vui lòng nhập câu hỏi.' }), { status: 400, headers });
  }

  const nc = await layNguCanh(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_ANON_KEY') || '');
  if (!nc.bat) return new Response(JSON.stringify({ error: 'Trợ lý ảo hiện đang tắt.' }), { status: 403, headers });
  const systemPrompt = `Bạn là trợ lý ảo thân thiện của Phòng khám Thú y Pethy. Trả lời bằng tiếng Việt ngắn gọn, rõ ràng, lịch sự (tối đa 150 từ trừ khi khách hỏi chi tiết). Chỉ dùng giá dịch vụ và lịch bác sĩ trong dữ liệu được cung cấp dưới đây; nếu không có thì hướng dẫn khách gọi 0961 143 105. Với câu hỏi triệu chứng/bệnh lý thú cưng, chỉ gợi ý chăm sóc ban đầu an toàn và nhắc đưa bé đi khám bác sĩ thú y, không kê đơn thuốc.\n\n${nc.text}`;

  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 450 }
    })
  });
  if (!r.ok) {
    return new Response(JSON.stringify({ error: 'Trợ lý AI tạm bận, vui lòng thử lại sau.' }), { status: 502, headers });
  }
  const data = await r.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) return new Response(JSON.stringify({ error: 'Không nhận được phản hồi từ AI.' }), { status: 502, headers });

  const u = data?.usageMetadata || {};
  const sbUrl = Deno.env.get('SUPABASE_URL'), sbSvc = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (sbUrl && sbSvc) {
    try {
      await fetch(`${sbUrl}/rest/v1/rpc/ghi_thong_ke_chatbot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: sbSvc, Authorization: `Bearer ${sbSvc}` },
        body: JSON.stringify({
          p_prompt: Number(u.promptTokenCount) || 0,
          p_output: Number(u.candidatesTokenCount) || 0,
          p_total: Number(u.totalTokenCount) || 0
        })
      });
    } catch (_) { /* không chặn phản hồi của khách nếu ghi thống kê lỗi */ }
  }
  return new Response(JSON.stringify({ reply, mode: 'ai' }), { status: 200, headers });
});
