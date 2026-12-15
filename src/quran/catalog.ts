export interface ReciterEntry {
  id: string;
  name: string;
  arabicName: string;
  riwayah: string;
  server: string;
}

const MQ = 'https://cdn.mp3quran.net/audio/';

/**
 * Whole-surah MP3 reciters verified in Mihrab's reciter catalogue (114 complete
 * surahs each, served as 001.mp3..114.mp3).
 */
export const RECITERS: readonly ReciterEntry[] = [
  { id: 'balilah', name: 'Bandar Balilah', arabicName: 'بندر بليلة', riwayah: 'Hafs', server: `${MQ}bandar-baleela/r1/` },
  { id: 'dosari-hafs', name: 'Ibrahim Al-Dosari', arabicName: 'إبراهيم الدوسري', riwayah: 'Hafs', server: `${MQ}ibrahim-dosari/r2/` },
  { id: 'dukhain', name: 'Haitham Al-Dukhain', arabicName: 'هيثم الدخين', riwayah: 'Hafs', server: `${MQ}haitham-dukhain/r1/` },
  { id: 'husary-qalun', name: 'Mahmoud Khalil Al-Husary (Qalun)', arabicName: 'محمود خليل الحصري', riwayah: 'Qalun', server: `${MQ}mahmoud-husary/r5/` },
  { id: 'husary-warsh', name: 'Mahmoud Khalil Al-Husary (Warsh)', arabicName: 'محمود خليل الحصري', riwayah: 'Warsh', server: `${MQ}mahmoud-husary/r3/` },
  { id: 'maasaraawi', name: 'Ahmad Issa Al-Maasaraawi', arabicName: 'أحمد عيسى المعصراوي', riwayah: 'Hafs', server: `${MQ}ahmad-masarawi/r1/` },
  { id: 'qalun-hudhaify', name: 'Ali Al-Hudhaify (Qalun)', arabicName: 'علي الحذيفي', riwayah: 'Qalun', server: `${MQ}ali-hudhaifi/r2/` },
  { id: 'salah-hashim', name: 'Salah Al-Hashim', arabicName: 'صلاح الهاشم', riwayah: 'Hafs', server: `${MQ}salah-hashim/r1/` },
  { id: 'salemi', name: 'Mansour Al-Salemi', arabicName: 'منصور السالمي', riwayah: 'Hafs', server: `${MQ}mansour-salimi/r1/` },
  { id: 'shubah-hudhaify', name: "Ali Al-Hudhaify (Shu'bah)", arabicName: 'علي الحذيفي', riwayah: "Shu'bah", server: `${MQ}ali-hudhaifi/r3/` },
  { id: 'tunaiji', name: 'Khalifa Al-Tunaiji', arabicName: 'خليفة الطنيجي', riwayah: 'Hafs', server: `${MQ}khalifa-tunaiji/r1/` },
  { id: 'warsh-koshi', name: 'Al-Oyoun Al-Koshi', arabicName: 'العيون الكوشي', riwayah: 'Warsh', server: `${MQ}laayoun-kouchi/r1/` },
  { id: 'zahrani', name: 'Abdulaziz Az-Zahrani', arabicName: 'عبدالعزيز الزهراني', riwayah: 'Hafs', server: `${MQ}abdulaziz-zahrani/r1/` },
];

export const SURAH_NAMES: readonly string[] = [
  'Al-Fatihah', 'Al-Baqarah', 'Ali Imran', 'An-Nisa', 'Al-Maidah', 'Al-Anam',
  'Al-Araf', 'Al-Anfal', 'At-Tawbah', 'Yunus', 'Hud', 'Yusuf',
  'Ar-Rad', 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Isra', 'Al-Kahf',
  'Maryam', 'Ta-Ha', 'Al-Anbiya', 'Al-Hajj', 'Al-Muminun', 'An-Nur',
  'Al-Furqan', 'Ash-Shuara', 'An-Naml', 'Al-Qasas', 'Al-Ankabut', 'Ar-Rum',
  'Luqman', 'As-Sajdah', 'Al-Ahzab', 'Saba', 'Fatir', 'Ya-Sin',
  'As-Saffat', 'Sad', 'Az-Zumar', 'Ghafir', 'Fussilat', 'Ash-Shura',
  'Az-Zukhruf', 'Ad-Dukhan', 'Al-Jathiyah', 'Al-Ahqaf', 'Muhammad', 'Al-Fath',
  'Al-Hujurat', 'Qaf', 'Adh-Dhariyat', 'At-Tur', 'An-Najm', 'Al-Qamar',
  'Ar-Rahman', 'Al-Waqiah', 'Al-Hadid', 'Al-Mujadila', 'Al-Hashr', 'Al-Mumtahanah',
  'As-Saff', 'Al-Jumuah', 'Al-Munafiqun', 'At-Taghabun', 'At-Talaq', 'At-Tahrim',
  'Al-Mulk', 'Al-Qalam', 'Al-Haqqah', 'Al-Maarij', 'Nuh', 'Al-Jinn',
  'Al-Muzzammil', 'Al-Muddaththir', 'Al-Qiyamah', 'Al-Insan', 'Al-Mursalat', 'An-Naba',
  'An-Naziat', 'Abasa', 'At-Takwir', 'Al-Infitar', 'Al-Mutaffifin', 'Al-Inshiqaq',
  'Al-Buruj', 'At-Tariq', 'Al-Ala', 'Al-Ghashiyah', 'Al-Fajr', 'Al-Balad',
  'Ash-Shams', 'Al-Layl', 'Ad-Duha', 'Ash-Sharh', 'At-Tin', 'Al-Alaq',
  'Al-Qadr', 'Al-Bayyinah', 'Az-Zalzalah', 'Al-Adiyat', 'Al-Qariah', 'At-Takathur',
  'Al-Asr', 'Al-Humazah', 'Al-Fil', 'Quraysh', 'Al-Maun', 'Al-Kawthar',
  'Al-Kafirun', 'An-Nasr', 'Al-Masad', 'Al-Ikhlas', 'Al-Falaq', 'An-Nas',
];

export function reciterById(id: string): ReciterEntry | undefined {
  return RECITERS.find(r => r.id === id);
}

export function surahUrl(reciter: ReciterEntry, surahNumber: number): string {
  return `${reciter.server}${String(surahNumber).padStart(3, '0')}.mp3`;
}
