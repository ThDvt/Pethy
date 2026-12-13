(async function(){
  const { db, el } = Pethy, { loiRpc, khoiDong } = Pethy.khu, { MUC } = Pethy.chuNuoi;
  const $ = id => document.getElementById(id);
  if (!await khoiDong('chu_nuoi', 'Chủ nuôi', MUC, '/chu-nuoi/thu-cung.html')) return;

  const cn = await db.from('chu_nuoi').select('id').limit(1);
  const chuId = cn.data && cn.data[0] && cn.data[0].id;
  if (!chuId) { $('ds').replaceChildren(el('p',{class:'loi'},'Tài khoản chưa có hồ sơ chủ nuôi. Vui lòng liên hệ phòng khám.')); $('form').hidden = true; return; }

  function suaThuCung(t){
    const d = el('dialog',{class:'xac-nhan',style:'max-width:440px;width:calc(100% - 32px)'});
    const ten = el('input',{id:'st-ten',value:t.ten || '',maxlength:'60'});
    const loai = el('input',{id:'st-loai',value:t.loai || '',list:'loai-goi-y',maxlength:'40'});
    const ns = el('input',{id:'st-ns',type:'date',value:t.ngay_sinh || '',max:Pethy.homNay()});
    const loi = el('p',{class:'loi',role:'alert',hidden:true});
    const dong = () => { d.close(); d.remove(); };
    const luu = el('button',{class:'nut chinh',type:'button',onclick:async () => {
      loi.hidden = true;
      const vTen = ten.value.trim(), vLoai = loai.value.trim(), vNs = ns.value || null;
      if (!vTen || !vLoai) { loi.textContent = 'Vui lòng nhập tên và loài.'; loi.hidden = false; return; }
      if (vNs && vNs > Pethy.homNay()) { loi.textContent = 'Ngày sinh không thể ở tương lai.'; loi.hidden = false; return; }
      luu.disabled = true;
      try {
        const { error } = await db.from('thu_cung').update({ ten: vTen, loai: vLoai, ngay_sinh: vNs }).eq('id', t.id);
        if (error) { loi.textContent = 'Không cập nhật được thú cưng. Vui lòng thử lại.'; loi.hidden = false; return; }
        dong(); await tai();
      } finally { luu.disabled = false; }
    }}, 'Lưu thay đổi');
    d.append(
      el('h2',{style:'margin:0 0 12px;font-size:20px'}, 'Sửa thông tin thú cưng'),
      el('div',{class:'truong'}, el('label',{for:'st-ten'}, 'Tên'), ten),
      el('div',{class:'truong'}, el('label',{for:'st-loai'}, 'Loài'), loai),
      el('div',{class:'truong'}, el('label',{for:'st-ns'}, 'Ngày sinh (không bắt buộc)'), ns),
      loi,
      el('div',{style:'display:flex;gap:12px;justify-content:flex-end;margin-top:20px'},
        el('button',{class:'nut phu',type:'button',onclick:dong}, 'Hủy'), luu));
    d.addEventListener('cancel', ev => { ev.preventDefault(); dong(); });
    document.body.append(d); d.showModal(); ten.focus();
  }

  async function tai(){
    const r = await db.from('thu_cung').select('id,ten,loai,ngay_sinh').order('ten');
    if (r.error) { $('ds').replaceChildren(el('p',{class:'loi'},'Không tải được danh sách.')); return; }
    if (!r.data.length) { $('ds').replaceChildren(el('p',{class:'ghi-chu'},'Bạn chưa thêm thú cưng nào.')); return; }
    $('ds').replaceChildren(...r.data.map(t => el('div',{class:'dong',style:'display:flex;justify-content:space-between;align-items:center;gap:12px'},
      el('div',{},
        el('div',{style:'font-size:20px;font-weight:700'}, t.ten),
        el('div',{class:'ghi-chu'}, t.loai + (t.ngay_sinh ? ', sinh ngày ' + t.ngay_sinh.split('-').reverse().join('/') : ''))),
      el('button',{class:'lien-ket',type:'button',onclick:() => suaThuCung(t)}, 'Sửa'))));
  }
  $('form').addEventListener('submit', async ev => {
    ev.preventDefault(); $('loi').hidden = true;
    const ten = $('ten').value.trim(), loai = $('loai').value.trim(), ns = $('ngay-sinh').value || null;
    if (!ten || !loai) { $('loi').textContent = 'Vui lòng nhập tên và loài.'; $('loi').hidden = false; return; }
    if (ns && ns > Pethy.homNay()) { $('loi').textContent = 'Ngày sinh không thể ở tương lai.'; $('loi').hidden = false; return; }
    $('gui').disabled = true;
    const { error } = await db.from('thu_cung').insert({ chu_nuoi_id: chuId, ten, loai, ngay_sinh: ns });
    $('gui').disabled = false;
    if (error) { $('loi').textContent = 'Không thêm được thú cưng. Vui lòng thử lại.'; $('loi').hidden = false; return; }
    $('form').reset(); await tai();
  });
  await tai();
  Pethy.khiDoi(['thu_cung'], tai);
})();
