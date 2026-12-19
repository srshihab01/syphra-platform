export interface CountryDialOption {
  code: string;
  name: string;
  dial: string;
  flag: string;
  minDigits: number;
  maxDigits: number;
  nationalPattern: RegExp;
  example: string;
  usesTrunkZero?: boolean;
}

export const SUPPORTED_COUNTRIES: CountryDialOption[] = [
  { code: 'BD', name: 'Bangladesh', dial: '+880', flag: '🇧🇩', minDigits: 10, maxDigits: 11, nationalPattern: /^1[3-9]\d{8}$/, example: '01712345678' },
  { code: 'IN', name: 'India', dial: '+91', flag: '🇮🇳', minDigits: 10, maxDigits: 10, nationalPattern: /^[6-9]\d{9}$/, example: '9876543210' },
  { code: 'PK', name: 'Pakistan', dial: '+92', flag: '🇵🇰', minDigits: 10, maxDigits: 11, nationalPattern: /^3\d{9}$/, example: '03001234567' },
  { code: 'US', name: 'United States', dial: '+1', flag: '🇺🇸', minDigits: 10, maxDigits: 10, nationalPattern: /^[2-9]\d{2}[2-9]\d{6}$/, example: '4155551234' },
  { code: 'GB', name: 'United Kingdom', dial: '+44', flag: '🇬🇧', minDigits: 10, maxDigits: 11, nationalPattern: /^7[1-9]\d{8}$/, example: '07911123456' },
  { code: 'SA', name: 'Saudi Arabia', dial: '+966', flag: '🇸🇦', minDigits: 9, maxDigits: 10, nationalPattern: /^5\d{8}$/, example: '0512345678' },
  { code: 'AE', name: 'United Arab Emirates', dial: '+971', flag: '🇦🇪', minDigits: 9, maxDigits: 10, nationalPattern: /^5\d{8}$/, example: '0501234567' },
  { code: 'MY', name: 'Malaysia', dial: '+60', flag: '🇲🇾', minDigits: 9, maxDigits: 11, nationalPattern: /^1\d{8,9}$/, example: '0123456789' },
  { code: 'SG', name: 'Singapore', dial: '+65', flag: '🇸🇬', minDigits: 8, maxDigits: 8, nationalPattern: /^[89]\d{7}$/, example: '81234567' },
  { code: 'QA', name: 'Qatar', dial: '+974', flag: '🇶🇦', minDigits: 8, maxDigits: 8, nationalPattern: /^[3567]\d{7}$/, example: '33123456' },
  { code: 'KW', name: 'Kuwait', dial: '+965', flag: '🇰🇼', minDigits: 8, maxDigits: 8, nationalPattern: /^[569]\d{7}$/, example: '51234567' },
  { code: 'OM', name: 'Oman', dial: '+968', flag: '🇴🇲', minDigits: 8, maxDigits: 8, nationalPattern: /^[79]\d{7}$/, example: '91234567' },
  { code: 'BH', name: 'Bahrain', dial: '+973', flag: '🇧🇭', minDigits: 8, maxDigits: 8, nationalPattern: /^[36]\d{7}$/, example: '36123456' },
  { code: 'CA', name: 'Canada', dial: '+1', flag: '🇨🇦', minDigits: 10, maxDigits: 10, nationalPattern: /^[2-9]\d{2}[2-9]\d{6}$/, example: '4165551234' },
  { code: 'AU', name: 'Australia', dial: '+61', flag: '🇦🇺', minDigits: 9, maxDigits: 10, nationalPattern: /^4\d{8}$/, example: '0412345678' },
  { code: 'DE', name: 'Germany', dial: '+49', flag: '🇩🇪', minDigits: 10, maxDigits: 12, nationalPattern: /^1[567]\d{8,9}$/, example: '015112345678' },
  { code: 'FR', name: 'France', dial: '+33', flag: '🇫🇷', minDigits: 9, maxDigits: 10, nationalPattern: /^[67]\d{8}$/, example: '0612345678' },
  { code: 'IT', name: 'Italy', dial: '+39', flag: '🇮🇹', minDigits: 9, maxDigits: 10, nationalPattern: /^3\d{8,9}$/, example: '3123456789' },
  { code: 'ES', name: 'Spain', dial: '+34', flag: '🇪🇸', minDigits: 9, maxDigits: 9, nationalPattern: /^[67]\d{8}$/, example: '612345678' },
  { code: 'NL', name: 'Netherlands', dial: '+31', flag: '🇳🇱', minDigits: 9, maxDigits: 10, nationalPattern: /^6\d{8}$/, example: '0612345678' },
  { code: 'SE', name: 'Sweden', dial: '+46', flag: '🇸🇪', minDigits: 9, maxDigits: 10, nationalPattern: /^7\d{8}$/, example: '0701234567' },
  { code: 'CH', name: 'Switzerland', dial: '+41', flag: '🇨🇭', minDigits: 9, maxDigits: 10, nationalPattern: /^7[5-9]\d{7}$/, example: '0791234567' },
  { code: 'PT', name: 'Portugal', dial: '+351', flag: '🇵🇹', minDigits: 9, maxDigits: 9, nationalPattern: /^9[1236]\d{7}$/, example: '912345678' },
  { code: 'PL', name: 'Poland', dial: '+48', flag: '🇵🇱', minDigits: 9, maxDigits: 9, nationalPattern: /^[4-8]\d{8}$/, example: '512345678' },
  { code: 'TR', name: 'Turkey', dial: '+90', flag: '🇹🇷', minDigits: 10, maxDigits: 11, nationalPattern: /^5\d{9}$/, example: '05321234567' },
  { code: 'ID', name: 'Indonesia', dial: '+62', flag: '🇮🇩', minDigits: 9, maxDigits: 13, nationalPattern: /^8\d{8,11}$/, example: '081234567890' },
  { code: 'TH', name: 'Thailand', dial: '+66', flag: '🇹🇭', minDigits: 9, maxDigits: 10, nationalPattern: /^[689]\d{8}$/, example: '0812345678' },
  { code: 'VN', name: 'Vietnam', dial: '+84', flag: '🇻🇳', minDigits: 9, maxDigits: 10, nationalPattern: /^[35789]\d{8}$/, example: '0912345678' },
  { code: 'PH', name: 'Philippines', dial: '+63', flag: '🇵🇭', minDigits: 10, maxDigits: 11, nationalPattern: /^9\d{9}$/, example: '09171234567' },
  { code: 'NP', name: 'Nepal', dial: '+977', flag: '🇳🇵', minDigits: 10, maxDigits: 10, nationalPattern: /^9[678]\d{8}$/, example: '9841234567' },
  { code: 'LK', name: 'Sri Lanka', dial: '+94', flag: '🇱🇰', minDigits: 9, maxDigits: 10, nationalPattern: /^7\d{8}$/, example: '0771234567' },
  { code: 'JP', name: 'Japan', dial: '+81', flag: '🇯🇵', minDigits: 10, maxDigits: 11, nationalPattern: /^[789]0\d{8}$/, example: '09012345678' },
  { code: 'KR', name: 'South Korea', dial: '+82', flag: '🇰🇷', minDigits: 9, maxDigits: 11, nationalPattern: /^10\d{7,8}$/, example: '01012345678' },
  { code: 'CN', name: 'China', dial: '+86', flag: '🇨🇳', minDigits: 11, maxDigits: 11, nationalPattern: /^1[3-9]\d{9}$/, example: '13812345678' },
  { code: 'BR', name: 'Brazil', dial: '+55', flag: '🇧🇷', minDigits: 10, maxDigits: 11, nationalPattern: /^[1-9]{2}9?\d{8}$/, example: '11987654321' },
  { code: 'MX', name: 'Mexico', dial: '+52', flag: '🇲🇽', minDigits: 10, maxDigits: 10, nationalPattern: /^[1-9]\d{9}$/, example: '5512345678' },
  { code: 'AR', name: 'Argentina', dial: '+54', flag: '🇦🇷', minDigits: 10, maxDigits: 11, nationalPattern: /^9?\d{10}$/, example: '91123456789' },
  { code: 'EG', name: 'Egypt', dial: '+20', flag: '🇪🇬', minDigits: 10, maxDigits: 11, nationalPattern: /^1[0125]\d{8}$/, example: '01012345678' },
  { code: 'NG', name: 'Nigeria', dial: '+234', flag: '🇳🇬', minDigits: 10, maxDigits: 11, nationalPattern: /^[789][01]\d{8}$/, example: '08012345678' },
  { code: 'ZA', name: 'South Africa', dial: '+27', flag: '🇿🇦', minDigits: 9, maxDigits: 10, nationalPattern: /^[678]\d{8}$/, example: '0821234567' },
  { code: 'KE', name: 'Kenya', dial: '+254', flag: '🇰🇪', minDigits: 9, maxDigits: 10, nationalPattern: /^[17]\d{8}$/, example: '0712345678' },
  { code: 'NZ', name: 'New Zealand', dial: '+64', flag: '🇳🇿', minDigits: 8, maxDigits: 11, nationalPattern: /^2\d{7,9}$/, example: '0211234567' },
];

export function doesCountryUseTrunkZero(country: CountryDialOption): boolean {
  return country.usesTrunkZero ?? country.example.startsWith('0');
}

export function findCountryByCode(code: string): CountryDialOption | undefined {
  return SUPPORTED_COUNTRIES.find((c) => c.code === code);
}

export function findCountryByDial(dial: string): CountryDialOption {
  return SUPPORTED_COUNTRIES.find((c) => c.dial === dial) || SUPPORTED_COUNTRIES[0];
}
