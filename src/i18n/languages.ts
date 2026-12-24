export interface AppLanguageOption {
  code: string;
  country: string;
  flag: string;
  nativeName: string;
  englishName: string;
  rtl?: boolean;
}

export const SUPPORTED_LANGUAGES: ReadonlyArray<AppLanguageOption> = [
  { code: 'en', country: 'United States', flag: '🇺🇸', nativeName: 'English', englishName: 'English' },
  { code: 'bn-BD', country: 'Bangladesh', flag: '🇧🇩', nativeName: 'বাংলা', englishName: 'Bangla' },
  { code: 'ur', country: 'Pakistan', flag: '🇵🇰', nativeName: 'اردو', englishName: 'Urdu', rtl: true },
  { code: 'ar', country: 'Saudi Arabia', flag: '🇸🇦', nativeName: 'العربية', englishName: 'Arabic', rtl: true },
  { code: 'es', country: 'Spain', flag: '🇪🇸', nativeName: 'Español', englishName: 'Spanish' },
  { code: 'fr', country: 'France', flag: '🇫🇷', nativeName: 'Français', englishName: 'French' },
  { code: 'de', country: 'Germany', flag: '🇩🇪', nativeName: 'Deutsch', englishName: 'German' },
  { code: 'pt', country: 'Brazil', flag: '🇧🇷', nativeName: 'Português', englishName: 'Portuguese' },
  { code: 'it', country: 'Italy', flag: '🇮🇹', nativeName: 'Italiano', englishName: 'Italian' },
  { code: 'ru', country: 'Russia', flag: '🇷🇺', nativeName: 'Русский', englishName: 'Russian' },
  { code: 'tr', country: 'Türkiye', flag: '🇹🇷', nativeName: 'Türkçe', englishName: 'Turkish' },
  { code: 'fa', country: 'Iran', flag: '🇮🇷', nativeName: 'فارسی', englishName: 'Persian', rtl: true },
  { code: 'zh-CN', country: 'China', flag: '🇨🇳', nativeName: '简体中文', englishName: 'Chinese' },
  { code: 'zh-TW', country: 'Taiwan', flag: '🇹🇼', nativeName: '繁體中文', englishName: 'Chinese (Traditional)' },
  { code: 'ja', country: 'Japan', flag: '🇯🇵', nativeName: '日本語', englishName: 'Japanese' },
  { code: 'ko', country: 'South Korea', flag: '🇰🇷', nativeName: '한국어', englishName: 'Korean' },
  { code: 'id', country: 'Indonesia', flag: '🇮🇩', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian' },
  { code: 'ms', country: 'Malaysia', flag: '🇲🇾', nativeName: 'Bahasa Melayu', englishName: 'Malay' },
  { code: 'th', country: 'Thailand', flag: '🇹🇭', nativeName: 'ภาษาไทย', englishName: 'Thai' },
  { code: 'vi', country: 'Vietnam', flag: '🇻🇳', nativeName: 'Tiếng Việt', englishName: 'Vietnamese' },
  { code: 'fil', country: 'Philippines', flag: '🇵🇭', nativeName: 'Filipino', englishName: 'Filipino' },
  { code: 'nl', country: 'Netherlands', flag: '🇳🇱', nativeName: 'Nederlands', englishName: 'Dutch' },
  { code: 'pl', country: 'Poland', flag: '🇵🇱', nativeName: 'Polski', englishName: 'Polish' },
  { code: 'sv', country: 'Sweden', flag: '🇸🇪', nativeName: 'Svenska', englishName: 'Swedish' },
  { code: 'no', country: 'Norway', flag: '🇳🇴', nativeName: 'Norsk', englishName: 'Norwegian' },
  { code: 'da', country: 'Denmark', flag: '🇩🇰', nativeName: 'Dansk', englishName: 'Danish' },
  { code: 'fi', country: 'Finland', flag: '🇫🇮', nativeName: 'Suomi', englishName: 'Finnish' },
  { code: 'el', country: 'Greece', flag: '🇬🇷', nativeName: 'Ελληνικά', englishName: 'Greek' },
  { code: 'uk', country: 'Ukraine', flag: '🇺🇦', nativeName: 'Українська', englishName: 'Ukrainian' },
  { code: 'ro', country: 'Romania', flag: '🇷🇴', nativeName: 'Română', englishName: 'Romanian' },
  { code: 'sw', country: 'Kenya', flag: '🇰🇪', nativeName: 'Kiswahili', englishName: 'Swahili' },
  { code: 'ne', country: 'Nepal', flag: '🇳🇵', nativeName: 'नेपाली', englishName: 'Nepali' },
  { code: 'si', country: 'Sri Lanka', flag: '🇱🇰', nativeName: 'සිංහල', englishName: 'Sinhala' },
  { code: 'cs', country: 'Czech Republic', flag: '🇨🇿', nativeName: 'Čeština', englishName: 'Czech' },
  { code: 'hu', country: 'Hungary', flag: '🇭🇺', nativeName: 'Magyar', englishName: 'Hungarian' },
  { code: 'he', country: 'Israel', flag: '🇮🇱', nativeName: 'עברית', englishName: 'Hebrew', rtl: true },
  { code: 'uz', country: 'Uzbekistan', flag: '🇺🇿', nativeName: 'Oʻzbekcha', englishName: 'Uzbek' },
  { code: 'kk', country: 'Kazakhstan', flag: '🇰🇿', nativeName: 'Қазақша', englishName: 'Kazakh' },
];

export function getLanguageMeta(code: string): AppLanguageOption {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
}
