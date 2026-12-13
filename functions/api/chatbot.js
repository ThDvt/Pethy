// Cloudflare Pages Function (/api/chatbot): proxy an toàn gọi Gemini API cho chatbot Pethy.
// Đặt biến môi trường trên Cloudflare Dashboard:
// GEMINI_API_KEY (Secret), SUPABASE_URL, SUPABASE_ANON_KEY.

const JSON_HDR = { 'Content-Type': 'application/json; charset=utf-8' };

async function layNguCanh(supabaseUrl, anonKey) {
  if (!supabaseUrl || !anonKey) return { bat: true, text: '' };
  const h = { apikey: anonKey, Authorization: `Bearer ${anonKey}` };
  const doc = async (path) => {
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
  const cfg = Object.fromEntries((ch || []).map(x => [x.khoa, x.gia_tri]));
  if (cfg.chatbot_bat === 'false') return { bat: false, text: '' };

  const THU = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
  const dsDv = (dv || []).map(x => `- ${x.ten} (${x.loai}): ${Number(x.gia).toLocaleString('vi-VN')} đ${x.mo_ta ? ' — ' + x.mo_ta : ''}`).join('\n');
  const dsBs = (bs || []).map(x => {
    const ca = (x.lich_lam_viec || []).map(l => `${THU[l.thu] || l.thu} (${l.tu}-${l.den})`).join(', ');
    return `- Bs. ${x.ho_ten}${x.chuyen_mon ? ' (' + x.chuyen_mon + ')' : ''}: ${ca || 'Liên hệ phòng khám'}`;
  }).join('\n');
  const dsBv = (bv || []).map(x => `- ${x.tieu_de}${x.tom_tat ? ': ' + x.tom_tat : ''}`).join('\n');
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

export async function onRequestPost(context) {
  const { request, env } = context;
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) return new Response(JSON.stringify({ error: 'Chưa cấu hình GEMINI_API_KEY.' }), { status: 500, headers: JSON_HDR });

  let body;
  try { body = await request.json(); } catch { return new Response(JSON.stringify({ error: 'Dữ liệu không hợp lệ.' }), { status: 400, headers: JSON_HDR }); }

  const raw = Array.isArray(body?.messages) ? body.messages.slice(-8) : [];
  const contents = raw
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string' && m.text.trim())
    .map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text.trim().slice(0, 500) }] }));
  if (!contents.length || contents[contents.length - 1].role !== 'user') {
    return new Response(JSON.stringify({ error: 'Vui lòng nhập câu hỏi.' }), { status: 400, headers: JSON_HDR });
  }

  const nc = await layNguCanh(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
  if (!nc.bat) return new Response(JSON.stringify({ error: 'Trợ lý ảo hiện đang tắt.' }), { status: 403, headers: JSON_HDR });
  const systemPrompt = `Bạn là trợ lý ảo thân thiện của Phòng khám Thú y Pethy. Trả lời bằng tiếng Việt ngắn gọn, rõ ràng, lịch sự (tối đa 150 từ trừ khi khách hỏi chi tiết). Chỉ dùng giá dịch vụ và lịch bác sĩ trong dữ liệu được cung cấp dưới đây; nếu không có thì hướng dẫn khách gọi 0961 143 105. Với câu hỏi triệu chứng/bệnh lý thú cưng, chỉ gợi ý chăm sóc ban đầu an toàn và nhắc đưa bé đi khám bác sĩ thú y, không kê đơn thuốc.\n\n${nc.text}`;

  const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents,
      generationConfig: { temperature: 0.4, maxOutputTokens: 450 }
    })
  });
  if (!r.ok) return new Response(JSON.stringify({ error: 'Trợ lý AI tạm bận, vui lòng thử lại sau.' }), { status: 502, headers: JSON_HDR });
  const data = await r.json();
  const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!reply) return new Response(JSON.stringify({ error: 'Không nhận được phản hồi từ AI.' }), { status: 502, headers: JSON_HDR });

  const u = data?.usageMetadata || {};
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/ghi_thong_ke_chatbot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
        body: JSON.stringify({
          p_prompt: Number(u.promptTokenCount) || 0,
          p_output: Number(u.candidatesTokenCount) || 0,
          p_total: Number(u.totalTokenCount) || 0
        })
      });
    } catch (_) {}
  }
  return new Response(JSON.stringify({ reply, mode: 'ai' }), { status: 200, headers: JSON_HDR });
}
