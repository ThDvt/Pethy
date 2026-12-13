(async function(){
  const { db, el, tien, gio } = Pethy, A = Pethy.admin, { khoiDong } = Pethy.khu, $ = A.$;
  if (!await khoiDong('chu_nuoi', 'Chủ nuôi', Pethy.chuNuoi.MUC, '/chu-nuoi/hoa-don.html')) return;
  const TT = {chua_thanh_toan:'Chưa thanh toán',thanh_toan_mot_phan:'Đã trả một phần',da_thanh_toan:'Đã thanh toán'};
  const PT = {tien_mat:'Tiền mặt',chuyen_khoan:'Chuyển khoản'};
  async function tai(){
    document.getElementById('hd-con')?.remove();
    const mo = new Set([...document.querySelectorAll('#vung details[open]')].map(d => d.dataset.id));
    const r = await db.from('hoa_don').select('id,tong_tien,trang_thai,created_at,thanh_toan(so_tien,phuong_thuc,thoi_gian),ct_hoa_don(mo_ta,so_luong,thanh_tien),lich_hen(thu_cung(ten))', { count: 'exact' }).neq('trang_thai','da_huy').order('created_at',{ascending:false}).limit(50);
    if (r.error) return A.baoLoi('Không tải được hóa đơn. Vui lòng tải lại trang.');
    const ds = r.data || [];
    $('vung').replaceChildren(...(ds.length ? ds.map(h => {
      const da = (h.thanh_toan || []).reduce((s, t) => s + t.so_tien, 0);
      const ckCho = el('div');
      if (h.trang_thai !== 'da_thanh_toan') Pethy.chuyenKhoan.khung(h.id, () => h.tong_tien - da).then(k => { if (k) ckCho.replaceChildren(k.nut, k.vung); });
      return el('details',{'data-id':h.id,style:'border-top:1px solid var(--vach)'},
        el('summary',{class:'hang',style:'cursor:pointer;list-style:none;border-bottom:0'},
          el('div',{class:'ten'}, h.lich_hen?.thu_cung?.ten || 'Thú cưng', el('div',{class:'nho',style:'font-weight:400'}, A.ngay(h.created_at))),
          Pethy.tt(h.trang_thai, TT[h.trang_thai]),
          el('div',{class:'gt'}, tien(h.tong_tien))),
        el('div',{style:'padding:0 0 16px'}, ...(h.ct_hoa_don || []).map(c => el('div',{class:'hang',style:'padding:6px 0;border-bottom:0;font-size:14px'}, el('div',{class:'ten',style:'font-weight:400'}, c.mo_ta + (c.so_luong > 1 ? ' x ' + c.so_luong : '')), el('div',{class:'gt',style:'font-size:14px'}, tien(c.thanh_tien)))),
          ...(h.thanh_toan || []).map(t => el('div',{class:'hang nho',style:'padding:4px 0;border-bottom:0'}, el('div',{class:'ten',style:'font-weight:400'}, 'Đã trả ' + A.ngay(t.thoi_gian) + ', ' + PT[t.phuong_thuc]), el('div',{class:'gt',style:'font-size:14px'}, tien(t.so_tien)))),
          h.trang_thai !== 'da_thanh_toan' ? el('div',{style:'font-weight:700;padding-top:8px'}, 'Còn lại ' + tien(h.tong_tien - da)) : null,
          el('div',{style:'margin-top:10px'}, el('button',{class:'lien-ket',type:'button',onclick:() => {
            Pethy.inPhieu('Hóa đơn dịch vụ', [
              ['Thú cưng', h.lich_hen?.thu_cung?.ten || 'Thú cưng'],
              ['Ngày lập', A.ngay(h.created_at)],
              ['Trạng thái', TT[h.trang_thai] || h.trang_thai]
            ], [{ten:'Nội dung'}, {ten:'SL',so:true}, {ten:'Thành tiền',so:true}],
            (h.ct_hoa_don || []).map(c => [c.mo_ta, String(c.so_luong), tien(c.thanh_tien)]),
            [
              {nhan:'Tổng cộng', giaTri:tien(h.tong_tien), dam:true, so:true},
              {nhan:'Đã thanh toán', giaTri:tien(da), so:true},
              h.tong_tien > da ? {nhan:'Còn lại', giaTri:tien(h.tong_tien - da), dam:true, so:true} : null
            ]);
          }}, 'In hóa đơn')), ckCho));
    }) : [A.rong('Bạn chưa có hóa đơn nào.')]));
    $('vung').firstChild && ($('vung').style.cssText = 'margin-top:20px');
    if (r.count > ds.length) $('vung').after(el('p',{class:'nho',id:'hd-con'},'Đang hiển thị ' + ds.length + ' hóa đơn gần nhất trong tổng số ' + r.count + '.'));
    $('vung').querySelectorAll('details').forEach(d => { if (mo.has(d.dataset.id)) d.open = true; });
  }
  await tai();
  Pethy.khiDoi(['hoa_don', 'thanh_toan'], tai);
})();
