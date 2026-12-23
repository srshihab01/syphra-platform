export interface AppLanguageOption {
  code: string;
  country: string;
  flag: string;
  nativeName: string;
  englishName: string;
  rtl?: boolean;
}

export const SUPPORTED_LANGUAGES: ReadonlyArray<AppLanguageOption> = [
  { code: 'en', country: 'United States / Global', flag: '🇺🇸', nativeName: 'English', englishName: 'English' },
  { code: 'bn-BD', country: 'Bangladesh', flag: '🇧🇩', nativeName: 'বাংলা (বাংলাদেশ)', englishName: 'Bangla (Bangladesh)' },
  { code: 'bn-IN', country: 'India', flag: '🇮🇳', nativeName: 'বাংলা (ভারত)', englishName: 'Bangla (India)' },
  { code: 'hi', country: 'India', flag: '🇮🇳', nativeName: 'हिन्दी', englishName: 'Hindi' },
  { code: 'ur', country: 'Pakistan', flag: '🇵🇰', nativeName: 'اردو', englishName: 'Urdu', rtl: true },
  { code: 'ar', country: 'Saudi Arabia / MENA', flag: '🇸🇦', nativeName: 'العربية', englishName: 'Arabic', rtl: true },
  { code: 'es', country: 'Spain / LATAM', flag: '🇪🇸', nativeName: 'Español', englishName: 'Spanish' },
  { code: 'fr', country: 'France', flag: '🇫🇷', nativeName: 'Français', englishName: 'French' },
  { code: 'de', country: 'Germany', flag: '🇩🇪', nativeName: 'Deutsch', englishName: 'German' },
  { code: 'pt', country: 'Brazil / Portugal', flag: '🇧🇷', nativeName: 'Português', englishName: 'Portuguese' },
  { code: 'it', country: 'Italy', flag: '🇮🇹', nativeName: 'Italiano', englishName: 'Italian' },
  { code: 'ru', country: 'Russia', flag: '🇷🇺', nativeName: 'Русский', englishName: 'Russian' },
  { code: 'tr', country: 'Türkiye', flag: '🇹🇷', nativeName: 'Türkçe', englishName: 'Turkish' },
  { code: 'fa', country: 'Iran', flag: '🇮🇷', nativeName: 'فارسی', englishName: 'Persian', rtl: true },
  { code: 'zh-CN', country: 'China', flag: '🇨🇳', nativeName: '简体中文', englishName: 'Chinese (Simplified)' },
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
  { code: 'sw', country: 'Kenya / East Africa', flag: '🇰🇪', nativeName: 'Kiswahili', englishName: 'Swahili' },
  { code: 'ne', country: 'Nepal', flag: '🇳🇵', nativeName: 'नेपाली', englishName: 'Nepali' },
  { code: 'si', country: 'Sri Lanka', flag: '🇱🇰', nativeName: 'සිංහල', englishName: 'Sinhala' },
  { code: 'ta', country: 'India / Singapore', flag: '🇮🇳', nativeName: 'தமிழ்', englishName: 'Tamil' },
  { code: 'te', country: 'India', flag: '🇮🇳', nativeName: 'తెలుగు', englishName: 'Telugu' },
  { code: 'gu', country: 'India', flag: '🇮🇳', nativeName: 'ગુજરાતી', englishName: 'Gujarati' },
  { code: 'mr', country: 'India', flag: '🇮🇳', nativeName: 'मराठी', englishName: 'Marathi' },
  { code: 'pa', country: 'India / Pakistan', flag: '🇮🇳', nativeName: 'ਪੰਜਾਬੀ', englishName: 'Punjabi' },
];

export function getLanguageMeta(code: string): AppLanguageOption {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
}
