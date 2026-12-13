-- =====================================================================
-- 16_ra_soat_bao_mat_va_hieu_nang.sql
-- Bản vá tổng hợp cho cơ sở dữ liệu đã cài trước đó (chạy lại nhiều lần được).
-- Dán toàn bộ nội dung file này vào Supabase SQL Editor rồi bấm Run.
-- =====================================================================

-- 1. Chỉ mục chống đặt trùng giờ cho cùng thú cưng và các chỉ mục hiệu năng/FK
CREATE UNIQUE INDEX IF NOT EXISTS uq_lich_hen_thucung_gio
  ON lich_hen (thu_cung_id, thoi_gian) WHERE trang_thai <> 'da_huy';
CREATE INDEX IF NOT EXISTS idx_lich_hen_nguoi_xn  ON lich_hen (nguoi_xac_nhan_id);
CREATE INDEX IF NOT EXISTS idx_danh_gia_hien_thi  ON danh_gia (created_at DESC) WHERE hien_thi;
CREATE INDEX IF NOT EXISTS idx_mui_tiem_bac_si    ON mui_tiem (bac_si_id);
CREATE INDEX IF NOT EXISTS idx_bdk_nguoi          ON bien_dong_kho (nguoi_thuc_hien_id);
CREATE INDEX IF NOT EXISTS idx_hoa_don_trang_thai ON hoa_don (trang_thai);
CREATE INDEX IF NOT EXISTS idx_hoa_don_created_at ON hoa_don (created_at);
CREATE INDEX IF NOT EXISTS idx_hoa_don_thu_ngan   ON hoa_don (thu_ngan_id);
CREATE INDEX IF NOT EXISTS idx_thanh_toan_thu_ngan ON thanh_toan (thu_ngan_id);
CREATE INDEX IF NOT EXISTS idx_nhac_lich_nguoi    ON nhac_lich (nguoi_thuc_hien_id);

-- 2. Siết ràng buộc đường dẫn ảnh đại diện bác sĩ (chặn lách qua query string / traversal)
ALTER TABLE public.ho_so_bac_si DROP CONSTRAINT IF EXISTS ho_so_bac_si_anh_dai_dien_dung_thu_muc;
ALTER TABLE public.ho_so_bac_si ADD CONSTRAINT ho_so_bac_si_anh_dai_dien_dung_thu_muc
  CHECK (anh_dai_dien IS NULL OR (
    length(anh_dai_dien) <= 500
    AND anh_dai_dien ~ ('^https?://[^/?#]+/storage/v1/object/public/avatar-bac-si/' || tai_khoan_id::text || '/[^/?#]+$')
    AND anh_dai_dien !~ '/\.\.?$'
  )) NOT VALID;

-- 3. Nâng cấp kiểu tiền tệ (tong_tien, thanh_tien) lên bigint & cập nhật view cong_no_hoa_don
DROP VIEW IF EXISTS cong_no_hoa_don;
ALTER TABLE hoa_don ALTER COLUMN tong_tien TYPE bigint;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'ct_hoa_don'
       AND column_name = 'thanh_tien' AND data_type = 'integer'
  ) THEN
    ALTER TABLE ct_hoa_don DROP COLUMN thanh_tien;
    ALTER TABLE ct_hoa_don ADD COLUMN thanh_tien bigint GENERATED ALWAYS AS (so_luong::bigint * don_gia) STORED;
  END IF;
END $$;

-- 4. Tham số quản lý Chatbot cho Admin
INSERT INTO cau_hinh (khoa, gia_tri, mo_ta, cong_khai) VALUES
  ('chatbot_bat',      'true', 'Bật (true) hoặc tắt (false) trợ lý ảo chatbot trên website', true),
  ('chatbot_loi_chao', 'Xin chào! Mình là trợ lý ảo của Phòng khám Thú y Pethy. Bạn cần hỏi về bảng giá, lịch bác sĩ hay cách đặt lịch?', 'Lời chào mở đầu của chatbot', true),
  ('chatbot_ghi_chu',  '',     'Thông tin bổ sung cho chatbot trả lời khách (ví dụ: lịch nghỉ lễ, khuyến mãi)', true)
ON CONFLICT (khoa) DO NOTHING;

CREATE OR REPLACE FUNCTION cau_hinh_so(p_khoa text, p_mac_dinh integer) RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    (SELECT CASE WHEN c.gia_tri ~ '^[0-9]+$' THEN c.gia_tri::integer END
       FROM cau_hinh c WHERE c.khoa = p_khoa),
    p_mac_dinh)
$$;

CREATE OR REPLACE FUNCTION dat_lich(
  p_thu_cung  uuid,
  p_bac_si    uuid,
  p_dich_vu   uuid,
  p_thoi_gian timestamptz,
  p_vaccine   uuid DEFAULT NULL,
  p_ghi_chu   text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_vt   text;
  v_dv   dich_vu%ROWTYPE;
  v_chu  uuid;
  v_dem  integer;
  v_id   uuid;
  v_nhan boolean;
BEGIN
  v_vt := _yeu_cau_vai_tro('chu_nuoi', 'le_tan');
  IF v_vt = 'chu_nuoi' THEN PERFORM _gioi_han('dat_lich', 10, 60); END IF;
  v_nhan := v_vt <> 'chu_nuoi';   -- nhân viên đặt hộ thì xác nhận luôn

  SELECT t.chu_nuoi_id INTO v_chu FROM thu_cung t WHERE t.id = p_thu_cung;
  IF v_chu IS NULL THEN
    PERFORM _loi('THU_CUNG_KHONG_TON_TAI', 'Không tìm thấy thú cưng');
  END IF;
  IF v_vt = 'chu_nuoi' AND NOT la_chu_thu_cung(p_thu_cung) THEN
    PERFORM _loi('KHONG_CO_QUYEN', 'Thú cưng này không thuộc tài khoản của bạn');
  END IF;

  SELECT * INTO v_dv FROM dich_vu WHERE id = p_dich_vu AND dang_ap_dung;
  IF NOT FOUND THEN
    PERFORM _loi('DICH_VU_KHONG_HOP_LE', 'Dịch vụ không tồn tại hoặc đã ngừng áp dụng');
  END IF;

  IF v_dv.loai = 'tiem' THEN
    IF p_vaccine IS NULL THEN
      PERFORM _loi('VACCINE_BAT_BUOC', 'Dịch vụ tiêm phòng cần chọn loại vaccine');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM thuoc WHERE id = p_vaccine AND loai = 'vaccine' AND dang_ap_dung) THEN
      PERFORM _loi('VACCINE_KHONG_HOP_LE', 'Vaccine không tồn tại hoặc đã ngừng sử dụng');
    END IF;
  ELSIF p_vaccine IS NOT NULL THEN
    PERFORM _loi('VACCINE_KHONG_HOP_LE', 'Dịch vụ khám bệnh không chọn vaccine');
  END IF;

  IF v_vt = 'chu_nuoi' THEN
    PERFORM 1 FROM chu_nuoi WHERE id = v_chu FOR UPDATE;
    SELECT count(*) INTO v_dem
      FROM lich_hen l JOIN thu_cung t ON t.id = l.thu_cung_id
     WHERE t.chu_nuoi_id = v_chu
       AND l.trang_thai IN ('cho_xac_nhan', 'da_xac_nhan')
       AND l.thoi_gian > now();
    IF v_dem >= cau_hinh_so('gioi_han_lich_cho', 5) THEN
      PERFORM _loi('VUOT_GIOI_HAN_LICH',
                   'Bạn đã có quá nhiều lịch chưa diễn ra, vui lòng hoàn tất hoặc hủy bớt');
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM lich_hen
              WHERE thu_cung_id = p_thu_cung AND thoi_gian = p_thoi_gian AND trang_thai <> 'da_huy') THEN
    PERFORM _loi('THU_CUNG_TRUNG_GIO', 'Thú cưng này đã có lịch hẹn vào khung giờ này');
  END IF;

  IF NOT EXISTS (
       SELECT 1 FROM _khung_gio(p_bac_si,
                                (p_thoi_gian AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                                v_vt = 'chu_nuoi') g
        WHERE g.thoi_gian = p_thoi_gian) THEN
    IF EXISTS (SELECT 1 FROM lich_hen
                WHERE bac_si_id = p_bac_si AND thoi_gian = p_thoi_gian AND trang_thai <> 'da_huy') THEN
      PERFORM _loi('KHUNG_GIO_DA_DAT', 'Khung giờ này đã có người đặt, vui lòng chọn giờ khác');
    END IF;
    PERFORM _loi('KHUNG_GIO_KHONG_HOP_LE',
                 'Khung giờ không hợp lệ (ngoài giờ làm việc, đã qua hoặc ngoài thời hạn đặt trước)');
  END IF;

  BEGIN
    INSERT INTO lich_hen (thu_cung_id, bac_si_id, dich_vu_id, vaccine_id, thoi_gian,
                          trang_thai, nguoi_xac_nhan_id, ghi_chu)
    VALUES (p_thu_cung, p_bac_si, p_dich_vu, p_vaccine, p_thoi_gian,
            CASE WHEN v_nhan THEN 'da_xac_nhan' ELSE 'cho_xac_nhan' END,
            CASE WHEN v_nhan THEN auth.uid() END,
            nullif(btrim(p_ghi_chu), ''))
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    PERFORM _loi('KHUNG_GIO_DA_DAT', 'Khung giờ này vừa có người đặt, vui lòng chọn giờ khác');
  END;
  RETURN v_id;
END
$$;

CREATE OR REPLACE FUNCTION doi_lich(p_lich uuid, p_thoi_gian timestamptz, p_bac_si uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_vt  text;
  v_l   lich_hen%ROWTYPE;
  v_bs  uuid;
  v_nhan boolean;
BEGIN
  v_vt := _yeu_cau_vai_tro('chu_nuoi', 'le_tan');
  IF v_vt = 'chu_nuoi' THEN PERFORM _gioi_han('doi_lich', 10, 60); END IF;
  v_nhan := v_vt <> 'chu_nuoi';

  SELECT * INTO v_l FROM lich_hen WHERE id = p_lich FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM _loi('LICH_KHONG_TON_TAI', 'Không tìm thấy lịch hẹn');
  END IF;
  IF v_vt = 'chu_nuoi' AND NOT la_chu_lich_hen(p_lich) THEN
    PERFORM _loi('KHONG_CO_QUYEN', 'Lịch hẹn này không thuộc tài khoản của bạn');
  END IF;
  IF v_l.trang_thai NOT IN ('cho_xac_nhan', 'da_xac_nhan') THEN
    PERFORM _loi('LICH_KHONG_HOP_LE', 'Chỉ đổi được lịch đang chờ xác nhận hoặc đã xác nhận');
  END IF;
  IF v_vt = 'chu_nuoi'
     AND v_l.thoi_gian < now() + make_interval(hours => cau_hinh_so('huy_doi_truoc_gio', 2)) THEN
    PERFORM _loi('QUA_HAN_DOI_HUY', 'Đã quá hạn đổi lịch, vui lòng liên hệ phòng khám');
  END IF;

  v_bs := coalesce(p_bac_si, v_l.bac_si_id);
  IF v_bs = v_l.bac_si_id AND p_thoi_gian = v_l.thoi_gian THEN
    PERFORM _loi('KHONG_THAY_DOI', 'Giờ hẹn mới trùng với giờ hẹn hiện tại');
  END IF;

  IF EXISTS (SELECT 1 FROM lich_hen
              WHERE thu_cung_id = v_l.thu_cung_id AND thoi_gian = p_thoi_gian
                AND trang_thai <> 'da_huy' AND id <> p_lich) THEN
    PERFORM _loi('THU_CUNG_TRUNG_GIO', 'Thú cưng này đã có lịch hẹn vào khung giờ này');
  END IF;

  IF NOT EXISTS (
       SELECT 1 FROM _khung_gio(v_bs,
                                (p_thoi_gian AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
                                v_vt = 'chu_nuoi') g
        WHERE g.thoi_gian = p_thoi_gian) THEN
    IF EXISTS (SELECT 1 FROM lich_hen
                WHERE bac_si_id = v_bs AND thoi_gian = p_thoi_gian AND trang_thai <> 'da_huy') THEN
      PERFORM _loi('KHUNG_GIO_DA_DAT', 'Khung giờ này đã có người đặt, vui lòng chọn giờ khác');
    END IF;
    PERFORM _loi('KHUNG_GIO_KHONG_HOP_LE',
                 'Khung giờ không hợp lệ (ngoài giờ làm việc, đã qua hoặc ngoài thời hạn đặt trước)');
  END IF;

  BEGIN
    UPDATE lich_hen
       SET thoi_gian = p_thoi_gian,
           bac_si_id = v_bs,
           trang_thai = CASE WHEN v_nhan THEN 'da_xac_nhan' ELSE 'cho_xac_nhan' END,
           nguoi_xac_nhan_id = CASE WHEN v_nhan THEN auth.uid() END
     WHERE id = p_lich;
  EXCEPTION WHEN unique_violation THEN
    PERFORM _loi('KHUNG_GIO_DA_DAT', 'Khung giờ này vừa có người đặt, vui lòng chọn giờ khác');
  END;
END
$$;

CREATE OR REPLACE FUNCTION ke_don(p_ho_so uuid, p_dong jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_vt  text;
  v_hs  ho_so_kham%ROWTYPE;
  v_l   lich_hen%ROWTYPE;
  v_don uuid;
  v_ct  uuid;
  d     record;
  v_t   thuoc%ROWTYPE;
BEGIN
  v_vt := _yeu_cau_vai_tro('bac_si');

  SELECT * INTO v_hs FROM ho_so_kham WHERE id = p_ho_so FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM _loi('HO_SO_KHONG_TON_TAI', 'Không tìm thấy hồ sơ khám');
  END IF;
  SELECT * INTO v_l FROM lich_hen WHERE id = v_hs.lich_hen_id FOR UPDATE;
  IF v_vt = 'bac_si' AND v_l.bac_si_id <> auth.uid() THEN
    PERFORM _loi('KHONG_CO_QUYEN', 'Đây không phải hồ sơ khám của bạn');
  END IF;
  IF EXISTS (SELECT 1 FROM hoa_don WHERE lich_hen_id = v_l.id AND trang_thai <> 'da_huy') THEN
    PERFORM _loi('DA_LAP_HOA_DON', 'Lịch này đã lập hóa đơn, không thể thay đổi đơn thuốc');
  END IF;

  IF p_dong IS NULL OR jsonb_typeof(p_dong) <> 'array' OR jsonb_array_length(p_dong) = 0 THEN
    PERFORM _loi('DON_THUOC_TRONG', 'Đơn thuốc phải có ít nhất một thuốc');
  END IF;
  BEGIN
    -- Ép kiểu thật sự (dùng sum để planner không bỏ qua cột), sai kiểu sẽ nhảy vào EXCEPTION.
    PERFORM sum(((e->>'so_luong')::integer) + length(((e->>'thuoc_id')::uuid)::text))
       FROM jsonb_array_elements(p_dong) e;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_parameter_value THEN
    PERFORM _loi('DU_LIEU_DON_KHONG_HOP_LE', 'Dữ liệu đơn thuốc không đúng định dạng');
  END;
  IF (SELECT count(*) <> count(DISTINCT e->>'thuoc_id') FROM jsonb_array_elements(p_dong) e) THEN
    PERFORM _loi('THUOC_TRUNG', 'Một thuốc không được xuất hiện hai lần trong cùng đơn');
  END IF;

  SELECT id INTO v_don FROM don_thuoc WHERE ho_so_kham_id = p_ho_so;
  -- Khóa tất cả lô thuốc liên quan theo thứ tự cố định để tránh deadlock khi hoàn kho và xuất kho đồng thời.
  PERFORM 1 FROM lo_thuoc
   WHERE thuoc_id IN (
     SELECT DISTINCT c.thuoc_id FROM ct_don_thuoc c WHERE c.don_thuoc_id = v_don
     UNION
     SELECT DISTINCT (e->>'thuoc_id')::uuid FROM jsonb_array_elements(p_dong) e
   )
   ORDER BY thuoc_id, han_dung, id FOR UPDATE;

  IF v_don IS NULL THEN
    INSERT INTO don_thuoc (ho_so_kham_id) VALUES (p_ho_so) RETURNING id INTO v_don;
  ELSE
    -- Thay thế đơn cũ: hoàn kho các lô đã xuất rồi xóa các dòng cũ.
    INSERT INTO bien_dong_kho (lo_thuoc_id, nguoi_thuc_hien_id, loai, so_luong, ly_do)
    SELECT b.lo_thuoc_id, auth.uid(), 'dieu_chinh', -b.so_luong, 'Hoàn kho do kê lại đơn thuốc'
      FROM bien_dong_kho b JOIN ct_don_thuoc c ON c.id = b.ct_don_thuoc_id
     WHERE c.don_thuoc_id = v_don;
    DELETE FROM ct_don_thuoc WHERE don_thuoc_id = v_don;
  END IF;

  -- Xử lý theo thứ tự thuoc_id để hai giao dịch song song không khóa chéo nhau.
  FOR d IN
    SELECT (e->>'thuoc_id')::uuid AS thuoc_id,
           (e->>'so_luong')::integer AS so_luong,
           btrim(coalesce(e->>'lieu_dung', '')) AS lieu_dung
      FROM jsonb_array_elements(p_dong) e
     ORDER BY 1
  LOOP
    IF d.so_luong IS NULL OR d.so_luong <= 0 THEN
      PERFORM _loi('SO_LUONG_KHONG_HOP_LE', 'Số lượng thuốc phải lớn hơn 0');
    END IF;
    IF d.lieu_dung = '' THEN
      PERFORM _loi('THIEU_LIEU_DUNG', 'Mỗi thuốc cần có liều dùng');
    END IF;
    SELECT * INTO v_t FROM thuoc WHERE id = d.thuoc_id AND loai = 'thuoc' AND dang_ap_dung;
    IF NOT FOUND THEN
      PERFORM _loi('THUOC_KHONG_HOP_LE', 'Thuốc không tồn tại, là vaccine hoặc đã ngừng sử dụng');
    END IF;
    INSERT INTO ct_don_thuoc (don_thuoc_id, thuoc_id, so_luong, lieu_dung)
    VALUES (v_don, d.thuoc_id, d.so_luong, d.lieu_dung)
    RETURNING id INTO v_ct;
    PERFORM _xuat_kho(d.thuoc_id, d.so_luong, 'xuat_ke_don', v_ct, NULL);
  END LOOP;

  RETURN v_don;
END
$$;

CREATE OR REPLACE FUNCTION lap_hoa_don(p_lich uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_l    lich_hen%ROWTYPE;
  v_hd   uuid;
  v_tong bigint;
BEGIN
  PERFORM _yeu_cau_vai_tro('thu_ngan');
  SELECT * INTO v_l FROM lich_hen WHERE id = p_lich FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM _loi('LICH_KHONG_TON_TAI', 'Không tìm thấy lịch hẹn');
  END IF;
  IF v_l.trang_thai <> 'da_hoan_thanh' THEN
    PERFORM _loi('LICH_CHUA_HOAN_THANH', 'Chỉ lập hóa đơn cho lịch đã hoàn thành');
  END IF;
  IF EXISTS (SELECT 1 FROM hoa_don WHERE lich_hen_id = p_lich AND trang_thai <> 'da_huy') THEN
    PERFORM _loi('DA_LAP_HOA_DON', 'Lịch này đã có hóa đơn');
  END IF;

  INSERT INTO hoa_don (lich_hen_id, thu_ngan_id, tong_tien)
  VALUES (p_lich, auth.uid(), 0) RETURNING id INTO v_hd;

  INSERT INTO ct_hoa_don (hoa_don_id, mo_ta, so_luong, don_gia)
  SELECT v_hd, 'Dịch vụ: ' || d.ten, 1, d.gia
    FROM dich_vu d WHERE d.id = v_l.dich_vu_id
  UNION ALL
  SELECT v_hd, 'Thuốc: ' || t.ten || ' (' || t.don_vi || ')', c.so_luong, t.gia_ban
    FROM ho_so_kham h
    JOIN don_thuoc dt ON dt.ho_so_kham_id = h.id
    JOIN ct_don_thuoc c ON c.don_thuoc_id = dt.id
    JOIN thuoc t ON t.id = c.thuoc_id
   WHERE h.lich_hen_id = p_lich
  UNION ALL
  SELECT v_hd, 'Vaccine: ' || t.ten, 1, t.gia_ban
    FROM mui_tiem m JOIN thuoc t ON t.id = m.thuoc_id
   WHERE m.lich_hen_id = p_lich;

  SELECT coalesce(sum(thanh_tien), 0) INTO v_tong FROM ct_hoa_don WHERE hoa_don_id = v_hd;
  UPDATE hoa_don
     SET tong_tien = v_tong,
         trang_thai = CASE WHEN v_tong = 0 THEN 'da_thanh_toan' ELSE 'chua_thanh_toan' END
   WHERE id = v_hd;
  RETURN v_hd;
END
$$;

CREATE OR REPLACE FUNCTION ghi_thanh_toan(p_hoa_don uuid, p_so_tien integer, p_phuong_thuc text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_h    hoa_don%ROWTYPE;
  v_da   bigint;
  v_id   uuid;
BEGIN
  PERFORM _yeu_cau_vai_tro('thu_ngan');
  IF p_so_tien IS NULL OR p_so_tien <= 0 THEN
    PERFORM _loi('SO_TIEN_KHONG_HOP_LE', 'Số tiền thu phải lớn hơn 0');
  END IF;
  IF p_phuong_thuc IS NULL OR p_phuong_thuc NOT IN ('tien_mat', 'chuyen_khoan') THEN
    PERFORM _loi('PHUONG_THUC_KHONG_HOP_LE', 'Phương thức thanh toán không hợp lệ');
  END IF;
  SELECT * INTO v_h FROM hoa_don WHERE id = p_hoa_don FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM _loi('HOA_DON_KHONG_TON_TAI', 'Không tìm thấy hóa đơn');
  END IF;
  IF v_h.trang_thai NOT IN ('chua_thanh_toan', 'thanh_toan_mot_phan') THEN
    PERFORM _loi('HOA_DON_KHONG_HOP_LE', 'Hóa đơn đã thanh toán đủ hoặc đã hủy');
  END IF;

  SELECT coalesce(sum(so_tien), 0) INTO v_da FROM thanh_toan WHERE hoa_don_id = p_hoa_don;
  IF p_so_tien > v_h.tong_tien - v_da THEN
    PERFORM _loi('VUOT_SO_TIEN_CON_LAI',
                 format('Số tiền thu vượt quá số còn lại (%s đ)', v_h.tong_tien - v_da));
  END IF;

  INSERT INTO thanh_toan (hoa_don_id, thu_ngan_id, so_tien, phuong_thuc)
  VALUES (p_hoa_don, auth.uid(), p_so_tien, p_phuong_thuc) RETURNING id INTO v_id;

  UPDATE hoa_don
     SET trang_thai = CASE WHEN v_da + p_so_tien >= tong_tien THEN 'da_thanh_toan'
                           ELSE 'thanh_toan_mot_phan' END
   WHERE id = p_hoa_don;
  RETURN v_id;
END
$$;

CREATE OR REPLACE FUNCTION doanh_thu_theo_ngay(p_tu date, p_den date)
RETURNS TABLE (ngay date, so_giao_dich integer, tong_thu bigint, tien_mat bigint, chuyen_khoan bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM _yeu_cau_vai_tro('thu_ngan');
  IF p_tu IS NULL OR p_den IS NULL OR p_tu > p_den THEN
    PERFORM _loi('KHOANG_NGAY_KHONG_HOP_LE', 'Khoảng ngày không hợp lệ');
  END IF;
  RETURN QUERY
  SELECT (t.thoi_gian AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
         count(*)::integer,
         coalesce(sum(t.so_tien), 0)::bigint,
         coalesce(sum(t.so_tien) FILTER (WHERE t.phuong_thuc = 'tien_mat'), 0)::bigint,
         coalesce(sum(t.so_tien) FILTER (WHERE t.phuong_thuc = 'chuyen_khoan'), 0)::bigint
    FROM thanh_toan t
   WHERE t.thoi_gian >= (p_tu::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
     AND t.thoi_gian < ((p_den + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
   GROUP BY 1
   ORDER BY 1;
END
$$;

CREATE OR REPLACE FUNCTION xoa_tai_khoan(p_tai_khoan uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_t tai_khoan%ROWTYPE;
BEGIN
  PERFORM _yeu_cau_vai_tro();
  IF p_tai_khoan = auth.uid() THEN
    PERFORM _loi('KHONG_TU_XOA', 'Không thể tự xóa tài khoản của chính mình');
  END IF;
  SELECT * INTO v_t FROM tai_khoan WHERE id = p_tai_khoan FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM _loi('TAI_KHOAN_KHONG_TON_TAI', 'Không tìm thấy tài khoản');
  END IF;
  IF EXISTS (SELECT 1 FROM chu_nuoi c JOIN thu_cung t ON t.chu_nuoi_id = c.id WHERE c.tai_khoan_id = p_tai_khoan) THEN
    PERFORM _loi('TAI_KHOAN_DA_PHAT_SINH',
                 'Tài khoản đã có dữ liệu liên quan nên không thể xóa, hãy khóa tài khoản');
  END IF;
  BEGIN
    DELETE FROM auth.users WHERE id = p_tai_khoan;
  EXCEPTION WHEN foreign_key_violation THEN
    PERFORM _loi('TAI_KHOAN_DA_PHAT_SINH',
                 'Tài khoản đã có dữ liệu liên quan nên không thể xóa, hãy khóa tài khoản');
  END;
END
$$;

CREATE OR REPLACE FUNCTION ghi_nhat_ky() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_cu  jsonb;
  v_moi jsonb;
  v_row jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_moi := to_jsonb(NEW); v_row := v_moi;
  ELSIF TG_OP = 'UPDATE' THEN
    v_cu := to_jsonb(OLD); v_moi := to_jsonb(NEW); v_row := v_moi;
    IF v_cu = v_moi THEN RETURN NULL; END IF;
  ELSE
    v_cu := to_jsonb(OLD); v_row := v_cu;
  END IF;
  IF TG_TABLE_NAME IN ('ho_so_kham', 'don_thuoc', 'ct_don_thuoc') THEN
    v_cu  := CASE WHEN v_cu  IS NOT NULL THEN v_cu  - 'chan_doan' - 'can_nang' - 'nhiet_do' - 'ghi_chu' - 'lieu_dung' END;
    v_moi := CASE WHEN v_moi IS NOT NULL THEN v_moi - 'chan_doan' - 'can_nang' - 'nhiet_do' - 'ghi_chu' - 'lieu_dung' END;
  END IF;
  INSERT INTO nhat_ky (tai_khoan_id, hanh_dong, bang_tac_dong, ban_ghi_id, gia_tri_cu, gia_tri_moi)
  VALUES (CASE WHEN EXISTS (SELECT 1 FROM tai_khoan WHERE id = auth.uid()) THEN auth.uid() END,
          CASE TG_OP WHEN 'INSERT' THEN 'them' WHEN 'UPDATE' THEN 'sua' ELSE 'xoa' END,
          TG_TABLE_NAME, (v_row->>'id')::uuid, v_cu, v_moi);
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION doanh_thu_theo_thang(p_tu date, p_den date)
RETURNS TABLE (thang date, so_giao_dich integer, tong_thu bigint, tien_mat bigint, chuyen_khoan bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM _yeu_cau_vai_tro();
  IF p_tu IS NULL OR p_den IS NULL OR p_tu > p_den THEN
    PERFORM _loi('KHOANG_NGAY_KHONG_HOP_LE', 'Khoảng ngày không hợp lệ');
  END IF;
  RETURN QUERY
  SELECT date_trunc('month', t.thoi_gian AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
         count(*)::integer,
         coalesce(sum(t.so_tien), 0)::bigint,
         coalesce(sum(t.so_tien) FILTER (WHERE t.phuong_thuc = 'tien_mat'), 0)::bigint,
         coalesce(sum(t.so_tien) FILTER (WHERE t.phuong_thuc = 'chuyen_khoan'), 0)::bigint
    FROM thanh_toan t
   WHERE t.thoi_gian >= (p_tu::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
     AND t.thoi_gian < ((p_den + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
   GROUP BY 1
   ORDER BY 1;
END
$$;

CREATE OR REPLACE FUNCTION doanh_thu_theo_dich_vu(p_tu date, p_den date)
RETURNS TABLE (nhom text, ten text, so_luong bigint, tong_tien bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM _yeu_cau_vai_tro();
  IF p_tu IS NULL OR p_den IS NULL OR p_tu > p_den THEN
    PERFORM _loi('KHOANG_NGAY_KHONG_HOP_LE', 'Khoảng ngày không hợp lệ');
  END IF;
  RETURN QUERY
  SELECT split_part(c.mo_ta, ': ', 1),
         substring(c.mo_ta FROM position(': ' IN c.mo_ta) + 2),
         sum(c.so_luong)::bigint,
         sum(c.thanh_tien)::bigint
    FROM ct_hoa_don c
    JOIN hoa_don h ON h.id = c.hoa_don_id
   WHERE h.trang_thai <> 'da_huy'
     AND h.created_at >= (p_tu::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
     AND h.created_at < ((p_den + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
   GROUP BY 1, 2
   ORDER BY 4 DESC, 2;
END
$$;

CREATE VIEW cong_no_hoa_don AS
SELECT h.id AS hoa_don_id, h.lich_hen_id, h.created_at, c.ho_ten AS ten_chu_nuoi, c.so_dien_thoai,
       h.tong_tien,
       coalesce(sum(p.so_tien), 0)::bigint AS da_thu,
       (h.tong_tien - coalesce(sum(p.so_tien), 0))::bigint AS con_no
  FROM hoa_don h
  JOIN lich_hen l ON l.id = h.lich_hen_id
  JOIN thu_cung t ON t.id = l.thu_cung_id
  JOIN chu_nuoi c ON c.id = t.chu_nuoi_id
  LEFT JOIN thanh_toan p ON p.hoa_don_id = h.id
 WHERE h.trang_thai IN ('chua_thanh_toan', 'thanh_toan_mot_phan')
   AND vai_tro_hieu_luc() = 'admin'
 GROUP BY h.id, c.id;

GRANT SELECT ON cong_no_hoa_don TO authenticated;

-- 5. Bảng thống kê lượt hỏi và token AI của chatbot theo ngày
CREATE TABLE IF NOT EXISTS chatbot_thong_ke (
  ngay          date PRIMARY KEY,
  so_luot       integer NOT NULL DEFAULT 0 CHECK (so_luot >= 0),
  prompt_tokens bigint NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  total_tokens  bigint NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  cap_nhat_luc  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE chatbot_thong_ke ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON chatbot_thong_ke FROM PUBLIC, anon, authenticated;
GRANT SELECT ON chatbot_thong_ke TO authenticated;
DROP POLICY IF EXISTS chatbot_thong_ke_doc ON chatbot_thong_ke;
CREATE POLICY chatbot_thong_ke_doc ON chatbot_thong_ke FOR SELECT TO authenticated
  USING (vai_tro_hieu_luc() = 'admin');

CREATE OR REPLACE FUNCTION ghi_thong_ke_chatbot(p_prompt integer, p_output integer, p_total integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO chatbot_thong_ke (ngay, so_luot, prompt_tokens, output_tokens, total_tokens, cap_nhat_luc)
  VALUES (
    hom_nay(),
    1,
    greatest(coalesce(p_prompt, 0), 0),
    greatest(coalesce(p_output, 0), 0),
    greatest(coalesce(p_total, 0), 0),
    now()
  )
  ON CONFLICT (ngay) DO UPDATE SET
    so_luot       = chatbot_thong_ke.so_luot + 1,
    prompt_tokens = chatbot_thong_ke.prompt_tokens + EXCLUDED.prompt_tokens,
    output_tokens = chatbot_thong_ke.output_tokens + EXCLUDED.output_tokens,
    total_tokens  = chatbot_thong_ke.total_tokens + EXCLUDED.total_tokens,
    cap_nhat_luc  = now();
END
$$;
REVOKE EXECUTE ON FUNCTION ghi_thong_ke_chatbot(integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ghi_thong_ke_chatbot(integer, integer, integer) TO service_role;
