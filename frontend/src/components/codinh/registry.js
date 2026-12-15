import ThcReport, { getThcCardKpis, THC_COLUMNS } from './reports/ThcReport';
import PortKemReport, { getPortKemCardKpis, PORT_KEM_COLUMNS } from './reports/PortKemReport';
import QlctktTrienKhaiReport, { getQlctktCardKpis, buildQlctktColumns } from './reports/QlctktTrienKhaiReport';
import TongHopSuCoReport, { getTongHopSuCoCardKpis, buildTongHopSuCoColumns } from './reports/TongHopSuCoReport';
import TonTkTheoNgayReport, { getTonTkTheoNgayCardKpis, buildTonTkTheoNgayColumns } from './reports/TonTkTheoNgayReport';
import NghiemThuTheoNgayReport, { getNghiemThuTheoNgayCardKpis, buildNghiemThuTheoNgayColumns } from './reports/NghiemThuTheoNgayReport';
import BaoHongThcReport, { getBaoHongThcCardKpis, BAO_HONG_THC_COLUMNS } from './reports/BaoHongThcReport';
import NsldTongHopReport, { getNsldTongHopCardKpis, buildNsldTongHopColumns } from './reports/NsldTongHopReport';

/**
 * Registry ánh xạ giữa mã báo cáo (report key) và Component giao diện tương ứng.
 */
export const REPORT_REGISTRY = {
  thc: {
    key: 'thc',
    title: 'Bảo Dưỡng Tủ Hộp Cáp (THC)',
    component: ThcReport,
    getCardKpis: getThcCardKpis,
    columns: THC_COLUMNS,
    timeType: 'month',
  },
  port_kem: {
    key: 'port_kem',
    title: 'ĐH Port Kém',
    component: PortKemReport,
    getCardKpis: getPortKemCardKpis,
    columns: PORT_KEM_COLUMNS,
    timeType: 'month',
  },
  bao_hong_thc: {
    key: 'bao_hong_thc',
    title: 'Báo hỏng Tủ hộp cáp (THC)',
    component: BaoHongThcReport,
    getCardKpis: getBaoHongThcCardKpis,
    columns: BAO_HONG_THC_COLUMNS,
    timeType: 'month',
  },
  qlctkt_trien_khai: {
    key: 'qlctkt_trien_khai',
    title: 'Tổng Hợp TK',
    component: QlctktTrienKhaiReport,
    getCardKpis: getQlctktCardKpis,
    columns: buildQlctktColumns(),
    timeType: 'date',
  },
  tong_hop_su_co: {
    key: 'tong_hop_su_co',
    title: 'Tổng Hợp Sự Cố',
    component: TongHopSuCoReport,
    getCardKpis: getTongHopSuCoCardKpis,
    columns: buildTongHopSuCoColumns(),
    timeType: 'date',
  },
  ton_tk_theo_ngay: {
    key: 'ton_tk_theo_ngay',
    title: 'Tồn TK theo ngày',
    component: TonTkTheoNgayReport,
    getCardKpis: getTonTkTheoNgayCardKpis,
    columns: buildTonTkTheoNgayColumns(),
    timeType: 'date',
  },
  nghiem_thu_theo_ngay: {
    key: 'nghiem_thu_theo_ngay',
    title: 'Nghiệm thu theo ngày',
    component: NghiemThuTheoNgayReport,
    getCardKpis: getNghiemThuTheoNgayCardKpis,
    columns: buildNghiemThuTheoNgayColumns(),
    timeType: 'date',
  },
  nsld_tong_hop: {
    key: 'nsld_tong_hop',
    title: 'Năng suất lao động',
    component: NsldTongHopReport,
    getCardKpis: getNsldTongHopCardKpis,
    columns: buildNsldTongHopColumns(),
    timeType: 'date',
  },
};

/**
 * Lấy cấu hình báo cáo theo key (hoặc legacy categoryId: 13 -> thc, 14 -> port_kem).
 */
export function getReportConfig(keyOrId) {
  if (!keyOrId) return REPORT_REGISTRY.thc;

  const str = String(keyOrId).toLowerCase().trim();
  if (REPORT_REGISTRY[str]) {
    return REPORT_REGISTRY[str];
  }
  if (str.includes('bao_hong') || str.includes('báo hỏng')) {
    return REPORT_REGISTRY.bao_hong_thc;
  }
  if (str === '13' || str.includes('thc') || str.includes('hộp cáp')) {
    return REPORT_REGISTRY.thc;
  }
  if (str === '14' || str.includes('port')) {
    return REPORT_REGISTRY.port_kem;
  }
  if (str.includes('nghiem_thu_theo_ngay') || (str.includes('nghiem_thu') && str.includes('ngay'))) {
    return REPORT_REGISTRY.nghiem_thu_theo_ngay;
  }
  if (str.includes('nsld') || str.includes('nang_suat') || str.includes('năng suất')) {
    return REPORT_REGISTRY.nsld_tong_hop;
  }
  if (str.includes('ton_tk') || str.includes('theo_ngay')) {
    return REPORT_REGISTRY.ton_tk_theo_ngay;
  }
  if (str.includes('qlctkt') || str.includes('trien_khai')) {
    return REPORT_REGISTRY.qlctkt_trien_khai;
  }
  if (str.includes('su_co') || str.includes('tong_hop_su_co')) {
    return REPORT_REGISTRY.tong_hop_su_co;
  }

  return REPORT_REGISTRY.thc;
}
