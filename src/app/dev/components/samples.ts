import { formatRupiah } from "@/i18n/format";

/**
 * Sample text for /dev/components, a development page that never ships to
 * production: an English set and an Indonesian-length set (Indonesian runs
 * about a third longer), with the longest real tenant name we expect, a
 * 60-character kos name and an eight-digit amount. Not UI copy, so not in
 * messages/.
 */
export const KOS_NAME = "Kos Putri Melati Indah Residence Jalan Kaliurang Kilometer 7";
export const TENANT = "Muhammad Rizky Pratama";
export const ROOM = "Deluxe 12A";
export const BIG_AMOUNT = formatRupiah(31_450_000);
export const NEG_AMOUNT = formatRupiah(-50_000);

export const SAMPLES_ID = {
  page: "Komponen",
  light: "Terang",
  dark: "Gelap",
  date: "Selasa, 23 Desember",
  greeting: "Selamat pagi, Muhammad",
  inbox: "Kotak masuk",
  account: "Akun",
  back: "Kembali",
  subTitle: "Pembayaran sewa bulanan",
  tabTitle: "Tagihan",
  sectionTitle: "Perlu tindakan hari ini",
  sectionValue: "3 kamar",
  rowTitle: `Pembayaran sewa ${TENANT} untuk kamar ${ROOM} belum diterima sampai hari ini`,
  rowSecondary: `${KOS_NAME}, jatuh tempo Kamis, 25 Desember pukul 09.00`,
  rowValue: "Kam, 25 Des",
  rowAction: "Tandai lunas",
  errorTitle: "Catat pembayaran",
  errorMessage: "Tidak dapat menyimpan. Periksa koneksi Anda lalu coba lagi.",
  tryAgain: "Coba lagi",
  emptyTitle: "Belum ada tagihan untuk bulan ini",
  emptyText: "Tagihan baru akan muncul di sini setelah Anda menambahkan penyewa ke kamar.",
  emptyAction: "Tambah penyewa",
  offline: "Anda sedang luring. Terakhir disimpan pukul 09.12",
  info: "Pak Joko sudah mencatat pembayaran ini pukul 09.05",
  main: "Simpan dan lanjutkan",
  white: "Lewati untuk sekarang",
  row: "Tandai",
  danger: "Laporkan keadaan darurat",
  text: "Lupa kata sandi?",
  email: "Alamat email",
  emailHint: "Kami akan mengirim tautan masuk ke alamat ini.",
  password: "Kata sandi",
  passwordError: "Kata sandi minimal 10 karakter dan tidak boleh sama dengan email Anda.",
  segments: "Tampilan",
  todo: "Perlu dikerjakan",
  updates: "Pembaruan",
  theme: "Tema",
  system: "Sistem",
  lightTheme: "Terang",
  darkTheme: "Gelap",
  tabs: "Navigasi utama",
  tabHome: "Beranda",
  tabBills: "Tagihan",
  tabRooms: "Kamar",
  tabPeople: "Penyewa",
};

export type Samples = typeof SAMPLES_ID;

export const SAMPLES_EN: Samples = {
  page: "Components",
  light: "Light",
  dark: "Dark",
  date: "Tuesday, 23 December",
  greeting: "Good morning, Muhammad",
  inbox: "Inbox",
  account: "Account",
  back: "Back",
  subTitle: "Monthly rent payment",
  tabTitle: "Bills",
  sectionTitle: "Needs doing today",
  sectionValue: "3 rooms",
  rowTitle: `${TENANT} hasn't paid the rent for ${ROOM} yet`,
  rowSecondary: `${KOS_NAME}, due Thu, 25 Dec at 09:00`,
  rowValue: "Thu, 25 Dec",
  rowAction: "Mark paid",
  errorTitle: "Record payment",
  errorMessage: "Couldn't save. Check your connection and try again.",
  tryAgain: "Try again",
  emptyTitle: "No bills this month yet",
  emptyText: "New bills show here once you add tenants to rooms.",
  emptyAction: "Add a tenant",
  offline: "You're offline. Saved at 09:12",
  info: "Pak Joko recorded this payment at 09:05",
  main: "Save and continue",
  white: "Skip for now",
  row: "Mark",
  danger: "Report an emergency",
  text: "Forgot password?",
  email: "Email address",
  emailHint: "We'll send a sign-in link to this address.",
  password: "Password",
  passwordError: "Use at least 10 characters, and not your email.",
  segments: "Views",
  todo: "To do",
  updates: "Updates",
  theme: "Theme",
  system: "System",
  lightTheme: "Light",
  darkTheme: "Dark",
  tabs: "Main navigation",
  tabHome: "Home",
  tabBills: "Bills",
  tabRooms: "Rooms",
  tabPeople: "Tenants",
};
