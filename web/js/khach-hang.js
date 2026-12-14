(async function(){
  const { db, el } = Pethy, A = Pethy.admin, { loiRpc, khoiDong } = Pethy.khu, $ = A.$;
  if (!await khoiDong('le_tan', 'Lễ tân', [], '/le-tan/khach-hang.html')) return;
  const sdt = s => s ? s.replace(/^(\d{4})(\d{3})(\d+)$/, '$1 $2 $3') : '';
  const ngaySinh = s => s ? A.ngay(s + 'T00:00:00+07:00') : 'Chưa rõ ngày sinh';
  const o = el('input',{id:'tim',type:'search',maxlength:'60',placeholder:'Tên hoặc số điện thoại',style:'max-width:360px'});
  const ds = el('div',{style:'border-top:2px solid var(--muc);margin-top:16px'});
  let chon = null;
  const loc = s => s.replace(/[%,()*\\]/g, ' ').trim();   // bỏ ký tự đặc biệt của bộ lọc PostgREST

  async function tim(){
    A.baoLoi('');
    let q = db.from('chu_nuoi').select('id,ho_ten,so_dien_thoai,dia_chi,tai_khoan_id', { count: 'exact' }).order('ho_ten').limit(30);
    const t = loc(o.value);
    if (t) q = q.or('ho_ten.ilike.%' + t + '%,so_dien_thoai.ilike.%' + t + '%');
    const r = await q; if (r.error) return A.baoLoi('Không tìm được khách. Vui lòng thử lại.');
    ds.replaceChildren(...((r.data || []).length ? r.data.map(c => el('div',{class:'hang'},
      el('div',{class:'ten'}, c.ho_ten, el('div',{class:'nho so',style:'font-weight:400'}, sdt(c.so_dien_thoai) + (c.dia_chi ? ', ' + c.dia_chi : ''))),
      c.tai_khoan_id ? el('span',{class:'tt'}, 'Có tài khoản') : el('span',{class:'nho'}, 'Khách trực tiếp'),
      el('button',{class:'nut',type:'button',onclick:() => moKhach(c)}, 'Mở'))) : [A.rong(t ? 'Không có khách nào khớp.' : 'Chưa có khách nào.')]),
      ...(r.count > (r.data || []).length ? [el('p',{class:'ghi-chu',id:'tim-con'},'Đang hiển thị ' + r.data.length + ' khách đầu tiên theo tên, còn ' + (r.count - r.data.length) + ' khách nữa. Gõ tên hoặc số điện thoại để tìm đúng người.')] : []));
  }

  async function moKhach(c){
    chon = c;
    const r = await db.from('thu_cung').select('id,ten,loai,ngay_sinh').eq('chu_nuoi_id', c.id).order('ten');
    if (r.error) return A.baoLoi('Không tải được thú cưng của khách.');
    const pets = r.data || [];
    $('hop-nd').replaceChildren(
      el('h2',{style:'margin:0;font-size:22px'}, c.ho_ten), el('div',{class:'nho so',style:'margin:4px 0 16px'}, sdt(c.so_dien_thoai)),
      el('div',{style:'border-top:2px solid var(--muc)'}, ...(pets.length ? pets.map(p => el('div',{class:'hang'},
        el('div',{class:'ten'}, p.ten, el('div',{class:'nho',style:'font-weight:400'}, p.loai + ', ' + ngaySinh(p.ngay_sinh))),
        el('a',{class:'nut chinh',href:'/le-tan/dat-lich.html?thu_cung=' + encodeURIComponent(p.id)}, 'Đặt lịch'))) : [A.rong('Khách chưa có thú cưng nào.')])),
      el('div',{style:'display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px 16px;margin-top:20px'},
        el('div',{style:'display:flex;flex-wrap:wrap;gap:16px;align-items:center'},
          el('button',{class:'lien-ket',type:'button',onclick:() => themThuCung(c)}, 'Thêm thú cưng'),
          el('button',{class:'lien-ket',type:'button',onclick:() => suaKhach(c)}, 'Sửa thông tin'),
          !c.tai_khoan_id ? el('button',{class:'lien-ket',type:'button',onclick:() => gopKhach(c)}, 'Gộp vào tài khoản') : null),
        el('button',{class:'lien-ket',type:'button',onclick:() => $('hop').close()}, 'Đóng')));
    if (!$('hop').open) $('hop').showModal();
  }

  function suaKhach(c){
    const ten = el('input',{id:'sk-t',value:c.ho_ten || '',maxlength:'80'});
    const dt = el('input',{id:'sk-d',inputmode:'tel',value:c.so_dien_thoai || '',maxlength:'12'});
    const dc = el('input',{id:'sk-a',value:c.dia_chi || '',maxlength:'200',placeholder:'Số nhà, phường, quận (không bắt buộc)'});
    Pethy.maSdt(dt);
    A.hop('Sửa thông tin khách', 'Cập nhật hồ sơ của ' + c.ho_ten + '.',
      [A.o('sk-t','Họ tên',ten), A.o('sk-d','Số điện thoại',dt), A.o('sk-a','Địa chỉ (không bắt buộc)',dc)],
      'Lưu thay đổi', async () => {
        const d = dt.value.replace(/[\s.]/g, '');
        if (!ten.value.trim()) return 'Vui lòng nhập họ tên.';
        if (!/^(\+84|0)[0-9]{9}$/.test(d)) return 'Số điện thoại không hợp lệ (ví dụ 0901234567).';
        const moi = { ho_ten: ten.value.trim(), so_dien_thoai: d, dia_chi: dc.value.trim() || null };
        const { error } = await db.from('chu_nuoi').update(moi).eq('id', c.id);
        if (error) return 'Không cập nhật được thông tin khách.';
        Object.assign(c, moi);
        return null;
      }, async () => { await tim(); await moKhach(c); });
  }

  async function gopKhach(c){
    const r = await db.from('chu_nuoi').select('id,ho_ten,so_dien_thoai').not('tai_khoan_id', 'is', null).order('ho_ten').limit(100);
    if (r.error) return A.baoLoi('Không tải được danh sách tài khoản đích.');
    const dsTk = (r.data || []).filter(x => x.id !== c.id);
    if (!dsTk.length) return A.baoLoi('Chưa có hồ sơ khách có tài khoản để gộp.');
    // Đưa khách trùng số điện thoại lên đầu danh sách cho lễ tân dễ chọn.
    dsTk.sort((a, b) => (b.so_dien_thoai === c.so_dien_thoai ? 1 : 0) - (a.so_dien_thoai === c.so_dien_thoai ? 1 : 0));
    const sel = el('select',{id:'g-dich'}, ...dsTk.map(x => el('option',{value:x.id},
      x.ho_ten + ' · ' + sdt(x.so_dien_thoai) + (x.so_dien_thoai === c.so_dien_thoai ? ' (trùng SĐT)' : ''))));
    A.hop('Gộp hồ sơ khách trực tiếp',
      'Toàn bộ thú cưng và lịch sử của "' + c.ho_ten + '" sẽ chuyển sang tài khoản đích, sau đó hồ sơ khách trực tiếp này được xóa.',
      [A.o('g-dich','Chọn tài khoản đích',sel)], 'Gộp hồ sơ', async () => {
        if (!sel.value) return 'Vui lòng chọn tài khoản đích.';
        const { error } = await db.rpc('gop_chu_nuoi', { p_cu: c.id, p_moi: sel.value });
        return error ? loiRpc(error) : null;
      }, tim);
  }

  function themThuCung(c){
    const ten = el('input',{id:'p-t',placeholder:'Ví dụ: Mít',maxlength:'60'}), loai = el('input',{id:'p-l',maxlength:'40',placeholder:'Chó, mèo, thỏ...'}), ns = el('input',{id:'p-n',type:'date',max:A.homNay()});
    A.hop('Thêm thú cưng', 'Khách: ' + c.ho_ten, [A.o('p-t','Tên',ten), A.o('p-l','Loài',loai), A.o('p-n','Ngày sinh (nếu biết)',ns)], 'Thêm', async () => {
      if (!ten.value.trim() || !loai.value.trim()) return 'Vui lòng nhập tên và loài.';
      if (ns.value && ns.value > A.homNay()) return 'Ngày sinh không thể ở tương lai.';
      const { error } = await db.from('thu_cung').insert({ chu_nuoi_id: c.id, ten: ten.value.trim(), loai: loai.value.trim(), ngay_sinh: ns.value || null });
      return error ? 'Không thêm được thú cưng. Vui lòng kiểm tra lại.' : null; }, () => moKhach(c));
  }

  function themKhach(){
    const ten = el('input',{id:'k-t',placeholder:'Ví dụ: Nguyễn Văn An',maxlength:'80'}), dt = el('input',{id:'k-d',inputmode:'tel',maxlength:'12',placeholder:'0901 234 567'}), dc = el('input',{id:'k-a',maxlength:'200',placeholder:'Số nhà, phường, quận (không bắt buộc)'});
    Pethy.maSdt(dt);
    A.hop('Thêm khách đến trực tiếp', 'Tạo hồ sơ cho khách chưa có tài khoản.', [A.o('k-t','Họ tên',ten), A.o('k-d','Số điện thoại',dt), A.o('k-a','Địa chỉ (không bắt buộc)',dc)], 'Thêm khách', async () => {
      const d = dt.value.replace(/[\s.]/g, '');
      if (!ten.value.trim()) return 'Vui lòng nhập họ tên.';
      if (!/^(\+84|0)[0-9]{9}$/.test(d)) return 'Số điện thoại không hợp lệ (ví dụ 0901234567).';
      const { error } = await db.from('chu_nuoi').insert({ ho_ten: ten.value.trim(), so_dien_thoai: d, dia_chi: dc.value.trim() || null });
      return error ? 'Không thêm được khách. Vui lòng kiểm tra lại.' : null; }, tim);
  }

  let h; o.addEventListener('input', () => { clearTimeout(h); h = setTimeout(tim, 300); });
  $('vung').replaceChildren(el('div',{style:'display:flex;flex-wrap:wrap;gap:12px 20px;align-items:flex-end;margin-top:20px;justify-content:space-between'},
    el('div',{class:'truong',style:'margin:0;flex:1 1 300px'}, el('label',{for:'tim'},'Tìm khách'), o),
    el('button',{class:'nut chinh',type:'button',onclick:themKhach}, 'Thêm khách mới')), ds);
  await tim();
  Pethy.khiDoi(['chu_nuoi', 'thu_cung'], tim);
})();
