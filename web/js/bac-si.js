Pethy.bacSi = {
  MUC: [{ten:'Lịch khám',href:'/bac-si/'}],
  TT: Pethy.TRANG_THAI,
  homNay: Pethy.homNay,
  async uid(){ const r = await Pethy.db.auth.getUser(); return r.data && r.data.user && r.data.user.id; }
};
