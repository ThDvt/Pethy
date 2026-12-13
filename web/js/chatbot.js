// Trợ lý ảo Pethy: gọi AI (Gemini qua Edge Function / Cloudflare Function) khi có CHATBOT_URL,
// tự động dự phòng bằng tra cứu dữ liệu phòng khám (dịch vụ, bác sĩ, bài viết) nếu chưa bật AI.
(function(){
  if (!window.Pethy) return;
  const { db, el, tien, MAU } = Pethy;
  const cfg = window.PETHY_CONFIG || {};
  const mau = /[?&]mau=1/.test(location.search);
  const endpoint = !mau && cfg.CHATBOT_URL ? cfg.CHATBOT_URL : '';
  const NS = 'http://www.w3.org/2000/svg';
  const THU = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

  function svgIcon(paths, sz){
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', sz || 22); s.setAttribute('height', sz || 22);
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('aria-hidden', 'true');
    paths.forEach(([t, at]) => { const e = document.createElementNS(NS, t); for (const k in at) e.setAttribute(k, at[k]); s.appendChild(e); });
    return s;
  }
  const ICO_CHAT = [['path', {'d': 'M7.9 20A9 9 0 1 0 4 16.1L2 22Z'}]];
  const ICO_DONG = [['path', {'d': 'M18 6 6 18'}], ['path', {'d': 'm6 6 12 12'}]];
  const ICO_GUI = [['path', {'d': 'M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z'}], ['path', {'d': 'M6 12h16'}]];

  let cache = null;
  async function taiDuLieu(){
    if (cache) return cache;
    if (!db || mau) {
      cache = { dv: MAU.dich_vu || [], bs: MAU.bac_si || [], bv: MAU.bai_viet || [] };
      return cache;
    }
    try {
      const [dv, bs, bv] = await Promise.all([
        db.from('dich_vu').select('ten,loai,gia,mo_ta').eq('dang_ap_dung', true).order('ten'),
        db.from('bac_si_cong_khai').select('ho_ten,chuyen_mon,lich_lam_viec').order('ho_ten'),
        db.from('bai_viet').select('tieu_de,tom_tat').eq('trang_thai', 'da_dang').order('ngay_dang', { ascending: false }).limit(5)
      ]);
      cache = { dv: dv.data || [], bs: bs.data || [], bv: bv.data || [] };
    } catch (_) {
      cache = { dv: MAU.dich_vu || [], bs: MAU.bac_si || [], bv: MAU.bai_viet || [] };
    }
    return cache;
  }

  async function traLoiDuPhong(cauHoi){
    const q = cauHoi.toLowerCase();
    const d = await taiDuLieu();
    if (/giá|bảng giá|dịch vụ|tiền|phí|khám|tiêm/.test(q)) {
      const ds = d.dv.map(x => `• ${x.ten}: ${tien(x.gia)}`).join('\n');
      return (ds ? 'Bảng giá dịch vụ hiện tại của Pethy:\n' + ds : 'Bạn có thể xem bảng giá trực tiếp tại mục Dịch vụ trên trang chủ.') + '\n\nBạn muốn đặt lịch khám hay tiêm phòng cho bé không?';
    }
    if (/bác sĩ|lịch làm|mấy giờ|ca làm/.test(q)) {
      const ds = d.bs.map(x => {
        const lich = (x.lich_lam_viec || []).map(l => `${THU[l.thu] || l.thu} (${l.tu}–${l.den})`).join(', ');
        return `• Bs. ${x.ho_ten}${x.chuyen_mon ? ' — ' + x.chuyen_mon : ''}\n  Lịch: ${lich || 'Liên hệ phòng khám'}`;
      }).join('\n');
      return ds || 'Bạn vui lòng xem danh sách bác sĩ ở trang chủ hoặc gọi 0961 143 105.';
    }
    if (/đặt lịch|hủy|đổi lịch|quy định/.test(q)) {
      return 'Quy trình đặt lịch tại Pethy:\n1. Đăng ký / đăng nhập tài khoản chủ nuôi và thêm thú cưng.\n2. Chọn dịch vụ, bác sĩ và khung giờ trống (đặt trước tối thiểu 2 giờ, tối đa 30 ngày).\n3. Chờ lễ tân xác nhận.\nLưu ý: Bạn có thể đổi hoặc hủy lịch trước giờ hẹn tối thiểu 2 giờ.';
    }
    if (/địa chỉ|ở đâu|liên hệ|số điện thoại|giờ mở cửa|mở cửa/.test(q)) {
      return 'Phòng khám Thú y Pethy:\n• Địa chỉ: Yên Vinh, Quang Minh, Hà Nội\n• Điện thoại: 0961 143 105\n• Giờ mở cửa: 08:00 – 17:00 hằng ngày.';
    }
    if (/bài viết|tin tức|chăm sóc|kiến thức|bệnh/.test(q)) {
      const ds = d.bv.slice(0, 4).map(x => `• ${x.tieu_de}`).join('\n');
      return ds ? 'Một số bài viết mới trên Góc thú y:\n' + ds + '\n\nBạn có thể đọc chi tiết tại mục Tin tức.' : 'Mời bạn xem mục Tin tức / Góc thú y trên thanh menu.';
    }
    return 'Mình có thể hỗ trợ bạn tra cứu bảng giá dịch vụ, lịch bác sĩ, hướng dẫn đặt/hủy lịch và địa chỉ phòng khám. Nếu bé có dấu hiệu bất thường cần tư vấn gấp, vui lòng gọi 0961 143 105 hoặc đưa bé đến khám trực tiếp.';
  }

  const lichSu = [{ role: 'assistant', text: 'Xin chào! Mình là trợ lý ảo của Phòng khám Thú y Pethy. Bạn cần hỏi về bảng giá, lịch bác sĩ hay cách đặt lịch?' }];
  let dangGui = false;

  const nutMo = el('button', {
    class: 'cb-nut', type: 'button', hidden: !mau && !!db, 'aria-label': 'Mở trợ lý ảo Pethy', 'aria-expanded': 'false', title: 'Trợ lý Pethy'
  }, svgIcon(ICO_CHAT, 24));

  const danhSach = el('div', { class: 'cb-ds', role: 'log', 'aria-live': 'polite' });
  const oNhap = el('input', { type: 'text', placeholder: 'Nhập câu hỏi của bạn...', maxlength: '400', 'aria-label': 'Câu hỏi cho trợ lý Pethy' });
  const nutGui = el('button', { class: 'cb-gui', type: 'submit', 'aria-label': 'Gửi câu hỏi' }, svgIcon(ICO_GUI, 18));
  const form = el('form', { class: 'cb-nhap' }, oNhap, nutGui);

  const GOI_Y = ['Bảng giá dịch vụ', 'Lịch bác sĩ', 'Cách đặt lịch', 'Giờ mở cửa & địa chỉ'];
  const thanhGoiY = el('div', { class: 'cb-goi-y' }, ...GOI_Y.map(t =>
    el('button', { type: 'button', class: 'cb-chip', onclick: () => guiTin(t) }, t)
  ));

  const nutDong = el('button', { class: 'cb-dong', type: 'button', 'aria-label': 'Đóng trợ lý' }, svgIcon(ICO_DONG, 18));
  const hop = el('section', { class: 'cb-hop', hidden: true, 'aria-label': 'Trợ lý ảo Pethy' },
    el('div', { class: 'cb-dau' },
      el('div', {}, el('div', { class: 'cb-ten' }, 'Trợ lý Pethy'), el('div', { class: 'cb-phu' }, endpoint ? 'Hỗ trợ AI · Dữ liệu phòng khám' : 'Tra cứu nhanh phòng khám')),
      nutDong),
    danhSach, thanhGoiY, form);

  function veTin(){
    danhSach.replaceChildren(...lichSu.map(m =>
      el('div', { class: 'cb-tin ' + (m.role === 'user' ? 'cb-khach' : 'cb-bot') }, m.text)
    ));
    danhSach.scrollTop = danhSach.scrollHeight;
  }

  let daTat = false;
  async function guiTin(noiDung){
    if (daTat) return;
    const text = String(noiDung || '').trim();
    if (!text || dangGui) return;
    dangGui = true; nutGui.disabled = true; oNhap.value = '';
    lichSu.push({ role: 'user', text });
    lichSu.push({ role: 'assistant', text: 'Đang trả lời…' });
    veTin();

    try {
      let traLoi = '';
      if (endpoint) {
        const hdr = { 'Content-Type': 'application/json' };
        if (cfg.SUPABASE_URL && endpoint.startsWith(cfg.SUPABASE_URL) && cfg.SUPABASE_ANON_KEY) {
          hdr.apikey = cfg.SUPABASE_ANON_KEY;
          hdr.Authorization = 'Bearer ' + cfg.SUPABASE_ANON_KEY;
        }
        const r = await fetch(endpoint, {
          method: 'POST', headers: hdr,
          body: JSON.stringify({ messages: lichSu.slice(0, -1).slice(-8) })
        });
        if (r.status === 403) {
          daTat = true; nutMo.hidden = true; hop.hidden = true;
          traLoi = 'Trợ lý ảo hiện đang tắt.';
        } else if (r.ok) {
          const data = await r.json();
          if (data && data.reply) traLoi = data.reply;
        }
      }
      if (!traLoi) traLoi = await traLoiDuPhong(text);
      lichSu[lichSu.length - 1] = { role: 'assistant', text: traLoi };
    } catch (_) {
      lichSu[lichSu.length - 1] = { role: 'assistant', text: await traLoiDuPhong(text) };
    } finally {
      dangGui = false; nutGui.disabled = false;
      veTin();
    }
  }

  let ghiChuPhongKham = '';
  async function taiCauHinh(){
    if (!db || mau) { nutMo.hidden = false; return; }
    try {
      const r = await db.from('cau_hinh').select('khoa,gia_tri').in('khoa', ['chatbot_bat', 'chatbot_loi_chao', 'chatbot_ghi_chu']);
      if (r.error || !r.data) { nutMo.hidden = false; return; }
      const m = Object.fromEntries(r.data.map(x => [x.khoa, x.gia_tri]));
      const bat = m.chatbot_bat !== 'false';
      daTat = !bat;
      nutMo.hidden = !bat;
      if (!bat) hop.hidden = true;
      if (m.chatbot_loi_chao && m.chatbot_loi_chao.trim()) {
        lichSu[0].text = m.chatbot_loi_chao.trim();
        if (!hop.hidden) veTin();
      }
      ghiChuPhongKham = (m.chatbot_ghi_chu || '').trim();
    } catch (_) { nutMo.hidden = false; }
  }

  function doiTrangThai(mo){
    if (daTat && mo) return;
    hop.hidden = !mo;
    nutMo.setAttribute('aria-expanded', String(mo));
    if (mo) { veTin(); oNhap.focus(); }
  }
  nutMo.addEventListener('click', () => doiTrangThai(hop.hidden));
  nutDong.addEventListener('click', () => { doiTrangThai(false); nutMo.focus(); });
  form.addEventListener('submit', ev => { ev.preventDefault(); guiTin(oNhap.value); });
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !hop.hidden) { doiTrangThai(false); nutMo.focus(); } });

  document.body.append(nutMo, hop);
  taiCauHinh();
  if (Pethy.khiDoi) Pethy.khiDoi(['cau_hinh'], taiCauHinh);
})();
