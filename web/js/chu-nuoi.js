// Menu và hàm dùng chung của khu chủ nuôi.
Pethy.chuNuoi = {
  MUC: [{ten:'Tổng quan',href:'/chu-nuoi/'},{ten:'Đặt lịch',href:'/chu-nuoi/dat-lich.html'},{ten:'Thú cưng',href:'/chu-nuoi/thu-cung.html'},{ten:'Hóa đơn',href:'/chu-nuoi/hoa-don.html'}],
  ngay: iso => new Date(iso).toLocaleDateString('vi-VN',{weekday:'long',day:'2-digit',month:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}),
  TRANG_THAI: Pethy.TRANG_THAI
};
