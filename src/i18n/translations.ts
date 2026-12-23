import { BN_FULL_DICT } from './bnDict';

/**
 * Ordered core English UI keys mapped positionally to compact native translation rows.
 * Covers navigation, auth, settings, chat, stories, reels, profile, security, email OTP,
 * common actions, toasts, and notification titles.
 */
export const I18N_KEYS = [
  'Home', 'Inbox', 'Reels', 'Profile', 'Settings', 'Language', 'Search', 'Cancel', 'Save', 'Close',
  'Confirm', 'Delete', 'Edit', 'Back', 'Next', 'Done', 'Send', 'Retry', 'Loading...', 'Sign In',
  'Sign Up', 'Log Out', 'Account', 'Notifications', 'Privacy and Security', 'Devices', 'Chat Settings',
  'Data and Storage', 'Saved Collections', 'Ask a Question', 'Report a Problem', 'Syphra FAQ & Guidelines',
  'Blue Tick Verification', 'Edit Profile Info', 'Full Name', 'Username', 'Bio', 'Phone Number', 'Email',
  'Follow', 'Following', 'Followers', 'Message', 'Share', 'Copy Link', 'Pin', 'Unpin', 'Mute', 'Unmute',
  'Block', 'Report', 'Active sessions & security logs', 'Themes, dark OLED mode & composer',
  'Media optimization & cache controls', 'Your bookmarked posts & custom folders',
  'Contact Syphra Support Center', 'Report abuse, accounts, or bugs', 'Rules, privacy policy & platform info',
  'App language & region', 'Search language or country...', 'Language updated',
  'Forgot Password?', 'Reset Account Password', 'Send Code', 'Verify Email', 'Verification Code',
  'New Password', 'Confirm Password', 'Reset Password', 'Two-Factor Auth (2FA)', 'Chat Lock',
  'Turn Off Chat Lock', 'Disable 2FA', 'Recovery Email', 'Change Passcode', 'Auto-Lock',
  'Self-Destruct Chats', 'No notifications yet', 'Story Reaction', 'New Follower', 'New Comment',
  'Security Alert', 'System Update', 'Account not found for this email address.',
  'Password reset code sent! Check your inbox.', 'Verification code sent! Check your inbox.',
  'Email verified and linked to your account!', 'Profile info updated!', 'Link copied!',
  'Saved to collection!', 'Story uploaded!', 'Copied to clipboard!', 'Settings saved',
  'Default', 'Queen', 'Bubble Style', 'Chat Theme', 'On', 'Off', 'Protected', 'Standard',
] as const;

type Row = ReadonlyArray<string>;

const BN_ROW: Row = [
  'হোম', 'ইনবক্স', 'রিলস', 'প্রোফাইল', 'সেটিংস', 'ভাষা', 'অনুসন্ধান', 'বাতিল', 'সংরক্ষণ', 'বন্ধ',
  'নিশ্চিত করুন', 'মুছুন', 'এডিট', 'পিছনে', 'পরবর্তী', 'সম্পন্ন', 'পাঠান', 'আবার চেষ্টা', 'লোড হচ্ছে...', 'লগ ইন',
  'সাইন আপ', 'লগ আউট', 'অ্যাকাউন্ট', 'নোটিফিকেশন', 'প্রাইভেসি ও সিকিউরিটি', 'ডিভাইসসমূহ', 'চ্যাট সেটিংস',
  'ডেটা ও স্টোরেজ', 'সেভড কালেকশন', 'প্রশ্ন করুন', 'সমস্যা রিপোর্ট করুন', 'Syphra সহায়িকা ও নীতিমালা',
  'ব্লু টিক ভেরিফিকেশন', 'প্রোফাইল তথ্য এডিট', 'পূর্ণ নাম', 'ইউজারনেম', 'বায়ো', 'ফোন নম্বর', 'ইমেইল',
  'ফলো', 'ফলোয়িং', 'ফলোয়ার', 'মেসেজ', 'শেয়ার', 'লিংক কপি', 'পিন', 'আনপিন', 'মিউট', 'আনমিউট',
  'ব্লক', 'রিপোর্ট', 'সক্রিয় সেশন ও নিরাপত্তা লগ', 'থিম, ডার্ক মোড ও কম্পোজার',
  'মিডিয়া অপটিমাইজেশন ও ক্যাশ', 'আপনার সংরক্ষিত পোস্ট ও ফোল্ডার',
  'Syphra সাপোর্ট সেন্টারে যোগাযোগ', 'অপব্যবহার, অ্যাকাউন্ট বা বাগ রিপোর্ট', 'নিয়ম, প্রাইভেসি নীতি ও তথ্য',
  'অ্যাপের ভাষা ও অঞ্চল', 'ভাষা বা দেশ খুঁজুন...', 'ভাষা পরিবর্তন হয়েছে',
  'পাসওয়ার্ড ভুলে গেছেন?', 'অ্যাকাউন্ট পাসওয়ার্ড রিসেট', 'কোড পাঠান', 'ইমেইল ভেরিফাই', 'ভেরিফিকেশন কোড',
  'নতুন পাসওয়ার্ড', 'পাসওয়ার্ড নিশ্চিত করুন', 'পাসওয়ার্ড রিসেট করুন', 'টু-ফ্যাক্টর অথ (2FA)', 'চ্যাট লক',
  'চ্যাট লক বন্ধ করুন', '2FA বন্ধ করুন', 'রিকভারি ইমেইল', 'পাসকোড পরিবর্তন', 'অটো-লক',
  'সেল্ফ-ডিস্ট্রাক্ট চ্যাট', 'এখনো কোনো নোটিফিকেশন নেই', 'স্টোরি রিঅ্যাকশন', 'নতুন ফলোয়ার', 'নতুন কমেন্ট',
  'সিকিউরিটি অ্যালার্ট', 'সিস্টেম আপডেট', 'এই ইমেইলে কোনো অ্যাকাউন্ট পাওয়া যায়নি।',
  'পাসওয়ার্ড রিসেট কোড পাঠানো হয়েছে! ইনবক্স চেক করুন।', 'ভেরিফিকেশন কোড পাঠানো হয়েছে! ইনবক্স চেক করুন।',
  'ইমেইল ভেরিফাই হয়ে আপনার অ্যাকাউন্টে যুক্ত হয়েছে!', 'প্রোফাইল তথ্য আপডেট হয়েছে!', 'লিংক কপি হয়েছে!',
  'কালেকশনে সংরক্ষিত হয়েছে!', 'স্টোরি আপলোড হয়েছে!', 'ক্লিপবোর্ডে কপি হয়েছে!', 'সেটিংস সেভ হয়েছে',
  'ডিফল্ট', 'কুইন', 'বাবল স্টাইল', 'চ্যাট থিম', 'চালু', 'বন্ধ', 'সুরক্ষিত', 'সাধারণ',
];

const HI_ROW: Row = [
  'होम', 'इनबॉक्स', 'रील्स', 'प्रोफ़ाइल', 'सेटिंग्स', 'भाषा', 'खोजें', 'रद्द करें', 'सहेजें', 'बंद करें',
  'पुष्टि करें', 'हटाएँ', 'संपादित करें', 'वापस', 'आगे', 'हो गया', 'भेजें', 'पुनः प्रयास', 'लोड हो रहा है...', 'लॉग इन',
  'साइन अप', 'लॉग आउट', 'खाता', 'सूचनाएँ', 'गोपनीयता और सुरक्षा', 'डिवाइस', 'चैट सेटिंग्स',
  'डेटा और स्टोरेज', 'सहेजे गए संग्रह', 'सवाल पूछें', 'समस्या की रिपोर्ट करें', 'Syphra सहायता और नियम',
  'ब्लू टिक सत्यापन', 'प्रोफ़ाइल जानकारी संपादित करें', 'पूरा नाम', 'यूज़रनेम', 'बायो', 'फ़ोन नंबर', 'ईमेल',
  'फ़ॉलो', 'फ़ॉलोइंग', 'फ़ॉलोअर्स', 'संदेश', 'शेयर', 'लिंक कॉपी', 'पिन', 'अनपिन', 'म्यूट', 'अनम्यूट',
  'ब्लॉक', 'रिपोर्ट', 'सक्रिय सत्र और सुरक्षा लॉग', 'थीम, डार्क मोड और कंपोज़र',
  'मीडिया और कैश नियंत्रण', 'सहेजी गई पोस्ट और फ़ोल्डर',
  'Syphra सपोर्ट से संपर्क करें', 'दुरुपयोग या बग की रिपोर्ट करें', 'नियम और गोपनीयता नीति',
  'ऐप की भाषा और क्षेत्र', 'भाषा या देश खोजें...', 'भाषा अपडेट की गई',
  'पासवर्ड भूल गए?', 'खाता पासवर्ड रीसेट करें', 'कोड भेजें', 'ईमेल सत्यापित करें', 'सत्यापन कोड',
  'नया पासवर्ड', 'पासवर्ड की पुष्टि करें', 'पासवर्ड रीसेट करें', 'टू-फ़ैक्टर ऑथ (2FA)', 'चैट लॉक',
  'चैट लॉक बंद करें', '2FA बंद करें', 'रिकवरी ईमेल', 'पासकोड बदलें', 'ऑटो-लॉक',
  'स्वतः नष्ट चैट', 'अभी कोई सूचना नहीं', 'स्टोरी रिएक्शन', 'नया फ़ॉलोअर', 'नई टिप्पणी',
  'सुरक्षा अलर्ट', 'सिस्टम अपडेट', 'इस ईमेल से कोई खाता नहीं मिला।',
  'पासवर्ड रीसेट कोड भेजा गया! इनबॉक्स जाँचें।', 'सत्यापन कोड भेजा गया! इनबॉक्स जाँचें।',
  'ईमेल सत्यापित होकर खाते से जुड़ गया!', 'प्रोफ़ाइल अपडेट हो गई!', 'लिंक कॉपी हो गया!',
  'संग्रह में सहेजा गया!', 'स्टोरी अपलोड हो गई!', 'क्लिपबोर्ड पर कॉपी हो गया!', 'सेटिंग्स सहेजी गईं',
  'डिफ़ॉल्ट', 'क्वीन', 'बबल स्टाइल', 'चैट थीम', 'चालू', 'बंद', 'सुरक्षित', 'सामान्य',
];

const UR_ROW: Row = [
  'ہوم', 'ان باکس', 'ریلز', 'پروفائل', 'سیٹنگز', 'زبان', 'تلاش کریں', 'منسوخ', 'محفوظ کریں', 'بند کریں',
  'تصدیق کریں', 'حذف کریں', 'ترمیم', 'واپس', 'اگلا', 'مکمل', 'بھیجیں', 'دوبارہ کوشش', 'لوڈ ہو رہا ہے...', 'لاگ ان',
  'سائن اپ', 'لاگ آؤٹ', 'اکاؤنٹ', 'اطلاعات', 'پرائیویسی اور سیکیورٹی', 'ڈیوائسز', 'چیٹ سیٹنگز',
  'ڈیٹا اور اسٹوریج', 'محفوظ مجموعے', 'سوال پوچھیں', 'مسئلہ رپورٹ کریں', 'Syphra مدد اور اصول',
  'بلو ٹک تصدیق', 'پروفائل معلومات تبدیل کریں', 'پورا نام', 'صارف نام', 'بایو', 'فون نمبر', 'ای میل',
  'فالو', 'فالوئنگ', 'فالورز', 'پیغام', 'شیئر', 'لنک کاپی', 'پن', 'ان پن', 'میوٹ', 'ان میوٹ',
  'بلاک', 'رپورٹ', 'فعال سیشنز اور سیکیورٹی لاگز', 'تھیمز اور ڈارک موڈ',
  'میڈیا اور کیش کنٹرولز', 'محفوظ پوسٹس اور فولڈرز',
  'Syphra سپورٹ سے رابطہ کریں', 'بگ یا غلط استعمال رپورٹ کریں', 'قوانین اور پرائیویسی پالیسی',
  'ایپ کی زبان اور خطہ', 'زبان یا ملک تلاش کریں...', 'زبان تبدیل ہو گئی',
  'پاس ورڈ بھول گئے؟', 'اکاؤنٹ پاس ورڈ ری سیٹ', 'کوڈ بھیجیں', 'ای میل تصدیق', 'تصدیقی کوڈ',
  'نیا پاس ورڈ', 'پاس ورڈ کی تصدیق', 'پاس ورڈ ری سیٹ کریں', 'ٹو فیکٹر آتھ (2FA)', 'چیٹ لاک',
  'چیٹ لاک بند کریں', '2FA بند کریں', 'ریکوری ای میل', 'پاس کوڈ تبدیل کریں', 'آٹو لاک',
  'خودکار ختم ہونے والی چیٹ', 'ابھی کوئی اطلاع نہیں', 'اسٹوری ردعمل', 'نیا فالور', 'نیا تبصرہ',
  'سیکیورٹی الرٹ', 'سسٹم اپ ڈیٹ', 'اس ای میل پر کوئی اکاؤنٹ نہیں ملا۔',
  'ری سیٹ کوڈ بھیج دیا گیا! ان باکس چیک کریں۔', 'تصدیقی کوڈ بھیج دیا گیا! ان باکس چیک کریں۔',
  'ای میل تصدیق ہو کر منسلک ہو گئی!', 'پروفائل اپ ڈیٹ ہو گئی!', 'لنک کاپی ہو گیا!',
  'محفوظ ہو گیا!', 'اسٹوری اپ لوڈ ہو گئی!', 'کاپی ہو گیا!', 'سیٹنگز محفوظ ہو گئیں',
  'ڈیفالٹ', 'کوئین', 'ببل اسٹائل', 'چیٹ تھیم', 'آن', 'آف', 'محفوظ', 'معیاری',
];

const AR_ROW: Row = [
  'الرئيسية', 'الرسائل', 'ريلز', 'الملف الشخصي', 'الإعدادات', 'اللغة', 'بحث', 'إلغاء', 'حفظ', 'إغلاق',
  'تأكيد', 'حذف', 'تعديل', 'رجوع', 'التالي', 'تم', 'إرسال', 'إعادة المحاولة', 'جارٍ التحميل...', 'تسجيل الدخول',
  'إنشاء حساب', 'تسجيل الخروج', 'الحساب', 'الإشعارات', 'الخصوصية والأمان', 'الأجهزة', 'إعدادات الدردشة',
  'البيانات والتخزين', 'المحفوظات', 'اسأل سؤالاً', 'الإبلاغ عن مشكلة', 'دليل Syphra والإرشادات',
  'توثيق العلامة الزرقاء', 'تعديل الملف الشخصي', 'الاسم الكامل', 'اسم المستخدم', 'النبذة', 'رقم الهاتف', 'البريد الإلكتروني',
  'متابعة', 'يتابع', 'المتابعون', 'مراسلة', 'مشاركة', 'نسخ الرابط', 'تثبيت', 'إلغاء التثبيت', 'كتم', 'إلغاء الكتم',
  'حظر', 'إبلاغ', 'الجلسات النشطة وسجلات الأمان', 'السمات والوضع الداكن',
  'تحسين الوسائط والذاكرة المؤقتة', 'المنشورات والمجلدات المحفوظة',
  'تواصل مع دعم Syphra', 'الإبلاغ عن إساءة أو خطأ', 'القواعد وسياسة الخصوصية',
  'لغة التطبيق والمنطقة', 'ابحث عن لغة أو دولة...', 'تم تحديث اللغة',
  'هل نسيت كلمة المرور؟', 'إعادة تعيين كلمة المرور', 'إرسال الرمز', 'تأكيد البريد', 'رمز التحقق',
  'كلمة المرور الجديدة', 'تأكيد كلمة المرور', 'إعادة التعيين', 'المصادقة الثنائية (2FA)', 'قفل الدردشة',
  'إيقاف قفل الدردشة', 'تعطيل 2FA', 'بريد الاسترداد', 'تغيير رمز الدخول', 'القفل التلقائي',
  'الدردشات ذاتية الحذف', 'لا توجد إشعارات بعد', 'تفاعل مع القصة', 'متابع جديد', 'تعليق جديد',
  'تنبيه أمني', 'تحديث النظام', 'لم يتم العثور على حساب لهذا البريد الإلكتروني.',
  'تم إرسال رمز إعادة التعيين! تحقق من بريدك.', 'تم إرسال رمز التحقق! تحقق من بريدك.',
  'تم توثيق البريد وربطه بحسابك!', 'تم تحديث الملف الشخصي!', 'تم نسخ الرابط!',
  'تم الحفظ في المجموعة!', 'تم رفع القصة!', 'تم النسخ!', 'تم حفظ الإعدادات',
  'افتراضي', 'كوين', 'نمط الفقاعات', 'سمة الدردشة', 'مفعل', 'متوقف', 'محمي', 'عادي',
];

const ES_ROW: Row = [
  'Inicio', 'Mensajes', 'Reels', 'Perfil', 'Ajustes', 'Idioma', 'Buscar', 'Cancelar', 'Guardar', 'Cerrar',
  'Confirmar', 'Eliminar', 'Editar', 'Atrás', 'Siguiente', 'Listo', 'Enviar', 'Reintentar', 'Cargando...', 'Iniciar sesión',
  'Registrarse', 'Cerrar sesión', 'Cuenta', 'Notificaciones', 'Privacidad y seguridad', 'Dispositivos', 'Ajustes de chat',
  'Datos y almacenamiento', 'Colecciones guardadas', 'Hacer una pregunta', 'Reportar problema', 'Ayuda y normas de Syphra',
  'Verificación azul', 'Editar perfil', 'Nombre completo', 'Usuario', 'Biografía', 'Teléfono', 'Correo electrónico',
  'Seguir', 'Siguiendo', 'Seguidores', 'Mensaje', 'Compartir', 'Copiar enlace', 'Fijar', 'Desfijar', 'Silenciar', 'Activar sonido',
  'Bloquear', 'Reportar', 'Sesiones activas y registros', 'Temas, modo oscuro y editor',
  'Optimización y caché', 'Publicaciones y carpetas guardadas',
  'Contactar soporte Syphra', 'Reportar abusos o errores', 'Reglas y política de privacidad',
  'Idioma y región', 'Buscar idioma o país...', 'Idioma actualizado',
  '¿Olvidaste tu contraseña?', 'Restablecer contraseña', 'Enviar código', 'Verificar correo', 'Código de verificación',
  'Nueva contraseña', 'Confirmar contraseña', 'Restablecer', 'Autenticación 2FA', 'Bloqueo de chat',
  'Desactivar bloqueo', 'Desactivar 2FA', 'Correo de recuperación', 'Cambiar código', 'Bloqueo automático',
  'Chats autodestructivos', 'Sin notificaciones aún', 'Reacción a historia', 'Nuevo seguidor', 'Nuevo comentario',
  'Alerta de seguridad', 'Actualización', 'No se encontró una cuenta con este correo.',
  '¡Código de restablecimiento enviado!', '¡Código de verificación enviado!',
  '¡Correo verificado y vinculado!', '¡Perfil actualizado!', '¡Enlace copiado!',
  '¡Guardado!', '¡Historia publicada!', '¡Copiado!', 'Ajustes guardados',
  'Predeterminado', 'Reina', 'Estilo de burbuja', 'Tema de chat', 'On', 'Off', 'Protegido', 'Estándar',
];

const FR_ROW: Row = [
  'Accueil', 'Messages', 'Reels', 'Profil', 'Paramètres', 'Langue', 'Rechercher', 'Annuler', 'Enregistrer', 'Fermer',
  'Confirmer', 'Supprimer', 'Modifier', 'Retour', 'Suivant', 'Terminé', 'Envoyer', 'Réessayer', 'Chargement...', 'Connexion',
  'Inscription', 'Déconnexion', 'Compte', 'Notifications', 'Confidentialité et sécurité', 'Appareils', 'Paramètres de chat',
  'Données et stockage', 'Collections', 'Poser une question', 'Signaler un problème', 'Aide et règles Syphra',
  'Badge bleu', 'Modifier le profil', 'Nom complet', "Nom d'utilisateur", 'Bio', 'Téléphone', 'E-mail',
  'Suivre', 'Abonnements', 'Abonnés', 'Message', 'Partager', 'Copier le lien', 'Épingler', 'Désépingler', 'Muet', 'Réactiver',
  'Bloquer', 'Signaler', 'Sessions actives et journaux', 'Thèmes, mode sombre et éditeur',
  'Optimisation et cache', 'Publications et dossiers',
  'Contacter le support Syphra', 'Signaler un abus ou un bug', 'Règles et confidentialité',
  'Langue et région', 'Rechercher une langue ou pays...', 'Langue mise à jour',
  'Mot de passe oublié ?', 'Réinitialiser le mot de passe', 'Envoyer le code', 'Vérifier e-mail', 'Code de vérification',
  'Nouveau mot de passe', 'Confirmer le mot de passe', 'Réinitialiser', 'Auth. à 2 facteurs (2FA)', 'Verrouillage de chat',
  'Désactiver le verrouillage', 'Désactiver 2FA', 'E-mail de récupération', 'Changer le code', 'Verrouillage auto',
  'Messages éphémères', 'Aucune notification', 'Réaction à la story', 'Nouvel abonné', 'Nouveau commentaire',
  'Alerte de sécurité', 'Mise à jour', 'Aucun compte trouvé pour cet e-mail.',
  'Code de réinitialisation envoyé !', 'Code de vérification envoyé !',
  'E-mail vérifié et lié !', 'Profil mis à jour !', 'Lien copié !',
  'Enregistré !', 'Story publiée !', 'Copié !', 'Paramètres enregistrés',
  'Défaut', 'Reine', 'Style de bulle', 'Thème du chat', 'Activé', 'Désactivé', 'Protégé', 'Standard',
];

const DE_ROW: Row = [
  'Start', 'Nachrichten', 'Reels', 'Profil', 'Einstellungen', 'Sprache', 'Suchen', 'Abbrechen', 'Speichern', 'Schließen',
  'Bestätigen', 'Löschen', 'Bearbeiten', 'Zurück', 'Weiter', 'Fertig', 'Senden', 'Erneut', 'Laden...', 'Anmelden',
  'Registrieren', 'Abmelden', 'Konto', 'Mitteilungen', 'Datenschutz & Sicherheit', 'Geräte', 'Chat-Einstellungen',
  'Daten & Speicher', 'Gespeichert', 'Frage stellen', 'Problem melden', 'Syphra Hilfe & Regeln',
  'Blauer Haken', 'Profil bearbeiten', 'Vollständiger Name', 'Benutzername', 'Bio', 'Telefonnummer', 'E-Mail',
  'Folgen', 'Folge ich', 'Follower', 'Nachricht', 'Teilen', 'Link kopieren', 'Anheften', 'Lösen', 'Stumm', 'Laut',
  'Blockieren', 'Melden', 'Aktive Sitzungen', 'Designs & Dunkelmodus',
  'Medien & Cache', 'Gespeicherte Beiträge',
  'Syphra Support', 'Missbrauch oder Fehler melden', 'Regeln & Datenschutz',
  'Sprache & Region', 'Sprache oder Land suchen...', 'Sprache aktualisiert',
  'Passwort vergessen?', 'Passwort zurücksetzen', 'Code senden', 'E-Mail prüfen', 'Bestätigungscode',
  'Neues Passwort', 'Passwort bestätigen', 'Zurücksetzen', '2-Faktor-Auth (2FA)', 'Chat-Sperre',
  'Sperre ausschalten', '2FA deaktivieren', 'Wiederherstellungs-E-Mail', 'Code ändern', 'Auto-Sperre',
  'Selbstlöschende Chats', 'Keine Mitteilungen', 'Story-Reaktion', 'Neuer Follower', 'Neuer Kommentar',
  'Sicherheitswarnung', 'System-Update', 'Kein Konto für diese E-Mail gefunden.',
  'Reset-Code gesendet!', 'Bestätigungscode gesendet!',
  'E-Mail bestätigt und verknüpft!', 'Profil aktualisiert!', 'Link kopiert!',
  'Gespeichert!', 'Story hochgeladen!', 'Kopiert!', 'Gespeichert',
  'Standard', 'Königin', 'Blasenstil', 'Chat-Design', 'An', 'Aus', 'Geschützt', 'Standard',
];

const PT_ROW: Row = [
  'Início', 'Mensagens', 'Reels', 'Perfil', 'Configurações', 'Idioma', 'Buscar', 'Cancelar', 'Salvar', 'Fechar',
  'Confirmar', 'Excluir', 'Editar', 'Voltar', 'Próximo', 'Concluir', 'Enviar', 'Tentar novamente', 'Carregando...', 'Entrar',
  'Criar conta', 'Sair', 'Conta', 'Notificações', 'Privacidade e segurança', 'Dispositivos', 'Config. de chat',
  'Dados e armazenamento', 'Salvos', 'Fazer uma pergunta', 'Relatar problema', 'Guia e regras Syphra',
  'Selo azul', 'Editar perfil', 'Nome completo', 'Usuário', 'Bio', 'Telefone', 'E-mail',
  'Seguir', 'Seguindo', 'Seguidores', 'Mensagem', 'Compartilhar', 'Copiar link', 'Fixar', 'Desafixar', 'Silenciar', 'Ativar som',
  'Bloquear', 'Denunciar', 'Sessões ativas e logs', 'Temas e modo escuro',
  'Otimização e cache', 'Publicações salvas',
  'Suporte Syphra', 'Denunciar abuso ou bugs', 'Regras e privacidade',
  'Idioma e região', 'Buscar idioma ou país...', 'Idioma atualizado',
  'Esqueceu a senha?', 'Redefinir senha', 'Enviar código', 'Verificar e-mail', 'Código de verificação',
  'Nova senha', 'Confirmar senha', 'Redefinir', 'Autenticação 2FA', 'Bloqueio de chat',
  'Desativar bloqueio', 'Desativar 2FA', 'E-mail de recuperação', 'Alterar código', 'Bloqueio automático',
  'Chats autodestrutivos', 'Nenhuma notificação', 'Reação ao story', 'Novo seguidor', 'Novo comentário',
  'Alerta de segurança', 'Atualização', 'Conta não encontrada para este e-mail.',
  'Código de redefinição enviado!', 'Código de verificação enviado!',
  'E-mail verificado e vinculado!', 'Perfil atualizado!', 'Link copiado!',
  'Salvo!', 'Story publicado!', 'Copiado!', 'Configurações salvas',
  'Padrão', 'Rainha', 'Estilo de balão', 'Tema do chat', 'Ativado', 'Desativado', 'Protegido', 'Padrão',
];

const RU_ROW: Row = [
  'Главная', 'Чаты', 'Рилс', 'Профиль', 'Настройки', 'Язык', 'Поиск', 'Отмена', 'Сохранить', 'Закрыть',
  'Подтвердить', 'Удалить', 'Изменить', 'Назад', 'Далее', 'Готово', 'Отправить', 'Повторить', 'Загрузка...', 'Войти',
  'Регистрация', 'Выйти', 'Аккаунт', 'Уведомления', 'Приватность и безопасность', 'Устройства', 'Настройки чата',
  'Данные и память', 'Сохранённое', 'Задать вопрос', 'Сообщить о проблеме', 'Правила Syphra',
  'Синяя галочка', 'Редактировать профиль', 'Полное имя', 'Имя пользователя', 'О себе', 'Телефон', 'Почта',
  'Подписаться', 'Подписки', 'Подписчики', 'Сообщение', 'Поделиться', 'Копировать ссылку', 'Закрепить', 'Открепить', 'Без звука', 'Со звуком',
  'Заблокировать', 'Пожаловаться', 'Активные сессии', 'Темы и тёмный режим',
  'Кэш и оптимизация', 'Сохранённые посты',
  'Поддержка Syphra', 'Сообщить об ошибке', 'Правила и приватность',
  'Язык и регион', 'Поиск языка или страны...', 'Язык обновлён',
  'Забыли пароль?', 'Сбросить пароль', 'Отправить код', 'Подтвердить почту', 'Код подтверждения',
  'Новый пароль', 'Подтвердите пароль', 'Сбросить', 'Двухфакторная защита (2FA)', 'Блокировка чата',
  'Выключить блокировку', 'Отключить 2FA', 'Резервная почта', 'Сменить код', 'Автоблокировка',
  'Самоуничтожающиеся чаты', 'Пока нет уведомлений', 'Реакция на историю', 'Новый подписчик', 'Новый комментарий',
  'Предупреждение безопасности', 'Обновление', 'Аккаунт с этой почтой не найден.',
  'Код сброса отправлен!', 'Код подтверждения отправлен!',
  'Почта подтверждена!', 'Профиль обновлён!', 'Ссылка скопирована!',
  'Сохранено!', 'История загружена!', 'Скопировано!', 'Настройки сохранены',
  'По умолчанию', 'Королева', 'Стиль пузырей', 'Тема чата', 'Вкл', 'Выкл', 'Защищён', 'Стандарт',
];

const TR_ROW: Row = [
  'Ana Sayfa', 'Mesajlar', 'Reels', 'Profil', 'Ayarlar', 'Dil', 'Ara', 'İptal', 'Kaydet', 'Kapat',
  'Onayla', 'Sil', 'Düzenle', 'Geri', 'İleri', 'Bitti', 'Gönder', 'Tekrar dene', 'Yükleniyor...', 'Giriş Yap',
  'Kayıt Ol', 'Çıkış Yap', 'Hesap', 'Bildirimler', 'Gizlilik ve Güvenlik', 'Cihazlar', 'Sohbet Ayarları',
  'Veri ve Depolama', 'Kaydedilenler', 'Soru Sor', 'Sorun Bildir', 'Syphra Yardım',
  'Mavi Tik', 'Profili Düzenle', 'Ad Soyad', 'Kullanıcı Adı', 'Biyografi', 'Telefon', 'E-posta',
  'Takip Et', 'Takip', 'Takipçi', 'Mesaj', 'Paylaş', 'Bağlantıyı Kopyala', 'Sabitle', 'Kaldır', 'Sessize Al', 'Sesi Aç',
  'Engelle', 'Şikayet Et', 'Aktif oturumlar', 'Temalar ve koyu mod',
  'Önbellek ve medya', 'Kaydedilen gönderiler',
  'Syphra Destek', 'Hata veya ihlal bildir', 'Kurallar ve gizlilik',
  'Uygulama dili ve bölge', 'Dil veya ülke ara...', 'Dil güncellendi',
  'Şifremi Unuttum?', 'Şifreyi Sıfırla', 'Kod Gönder', 'E-postayı Doğrula', 'Doğrulama Kodu',
  'Yeni Şifre', 'Şifreyi Onayla', 'Sıfırla', 'İki Adımlı Doğrulama (2FA)', 'Sohbet Kilidi',
  'Kilidi Kapat', '2FA Kapat', 'Kurtarma E-postası', 'Kod Değiştir', 'Otomatik Kilit',
  'Kendini Silen Sohbetler', 'Henüz bildirim yok', 'Hikaye Tepkisi', 'Yeni Takipçi', 'Yeni Yorum',
  'Güvenlik Uyarısı', 'Sistem Güncellemesi', 'Bu e-posta ile hesap bulunamadı.',
  'Sıfırlama kodu gönderildi!', 'Doğrulama kodu gönderildi!',
  'E-posta doğrulandı ve bağlandı!', 'Profil güncellendi!', 'Bağlantı kopyalandı!',
  'Kaydedildi!', 'Hikaye yüklendi!', 'Kopyalandı!', 'Ayarlar kaydedildi',
  'Varsayılan', 'Kraliçe', 'Balon Stili', 'Sohbet Teması', 'Açık', 'Kapalı', 'Korumalı', 'Standart',
];

const ID_ROW: Row = [
  'Beranda', 'Pesan', 'Reels', 'Profil', 'Pengaturan', 'Bahasa', 'Cari', 'Batal', 'Simpan', 'Tutup',
  'Konfirmasi', 'Hapus', 'Edit', 'Kembali', 'Lanjut', 'Selesai', 'Kirim', 'Coba lagi', 'Memuat...', 'Masuk',
  'Daftar', 'Keluar', 'Akun', 'Notifikasi', 'Privasi & Keamanan', 'Perangkat', 'Pengaturan Chat',
  'Data & Penyimpanan', 'Tersimpan', 'Tanya', 'Laporkan Masalah', 'Panduan Syphra',
  'Verifikasi Biru', 'Edit Profil', 'Nama Lengkap', 'Username', 'Bio', 'Telepon', 'Email',
  'Ikuti', 'Mengikuti', 'Pengikut', 'Pesan', 'Bagikan', 'Salin Tautan', 'Sematkan', 'Lepas', 'Bisukan', 'Bunyikan',
  'Blokir', 'Laporkan', 'Sesi aktif & log', 'Tema & mode gelap',
  'Media & cache', 'Postingan tersimpan',
  'Dukungan Syphra', 'Laporkan bug atau akun', 'Aturan & privasi',
  'Bahasa & wilayah aplikasi', 'Cari bahasa atau negara...', 'Bahasa diperbarui',
  'Lupa Kata Sandi?', 'Reset Kata Sandi', 'Kirim Kode', 'Verifikasi Email', 'Kode Verifikasi',
  'Kata Sandi Baru', 'Konfirmasi Sandi', 'Reset', 'Autentikasi 2FA', 'Kunci Chat',
  'Matikan Kunci Chat', 'Nonaktifkan 2FA', 'Email Pemulihan', 'Ubah Kode', 'Kunci Otomatis',
  'Chat Hapus Otomatis', 'Belum ada notifikasi', 'Reaksi Cerita', 'Pengikut Baru', 'Komentar Baru',
  'Peringatan Keamanan', 'Pembaruan', 'Akun tidak ditemukan untuk email ini.',
  'Kode reset terkirim!', 'Kode verifikasi terkirim!',
  'Email diverifikasi dan ditautkan!', 'Profil diperbarui!', 'Tautan disalin!',
  'Disimpan!', 'Cerita diunggah!', 'Disalin!', 'Pengaturan disimpan',
  'Default', 'Ratu', 'Gaya Gelembung', 'Tema Chat', 'Aktif', 'Mati', 'Terlindungi', 'Standar',
];

const ZH_CN_ROW: Row = [
  '首页', '消息', '短视频', '我的', '设置', '语言', '搜索', '取消', '保存', '关闭',
  '确认', '删除', '编辑', '返回', '下一步', '完成', '发送', '重试', '加载中...', '登录',
  '注册', '退出登录', '账号', '通知', '隐私与安全', '设备', '聊天设置',
  '数据与存储', '收藏夹', '提问', '报告问题', 'Syphra 帮助',
  '蓝V认证', '编辑资料', '姓名', '用户名', '简介', '手机号', '邮箱',
  '关注', '关注中', '粉丝', '私信', '分享', '复制链接', '置顶', '取消置顶', '静音', '取消静音',
  '拉黑', '举报', '活跃会话与日志', '主题与深色模式',
  '缓存与媒体优化', '收藏的帖子与文件夹',
  '联系 Syphra 客服', '举报违规或问题', '规则与隐私政策',
  '应用语言与地区', '搜索语言或国家...', '语言已更新',
  '忘记密码？', '重置密码', '发送验证码', '验证邮箱', '验证码',
  '新密码', '确认密码', '重置', '双重验证 (2FA)', '聊天锁',
  '关闭聊天锁', '关闭 2FA', '恢复邮箱', '修改密码', '自动锁定',
  '阅后即焚聊天', '暂无通知', '快拍回应', '新粉丝', '新评论',
  '安全警报', '系统更新', '未找到此邮箱对应的账号。',
  '重置验证码已发送！', '验证码已发送！',
  '邮箱验证成功！', '资料已更新！', '链接已复制！',
  '已保存！', '快拍已发布！', '已复制！', '设置已保存',
  '默认', '女王', '气泡样式', '聊天主题', '开', '关', '已保护', '标准',
];

const JA_ROW: Row = [
  'ホーム', '受信箱', 'リール', 'プロフィール', '設定', '言語', '検索', 'キャンセル', '保存', '閉じる',
  '確認', '削除', '編集', '戻る', '次へ', '完了', '送信', '再試行', '読み込み中...', 'ログイン',
  '新規登録', 'ログアウト', 'アカウント', '通知', 'プライバシーとセキュリティ', 'デバイス', 'チャット設定',
  'データとストレージ', '保存済み', '質問する', '問題を報告', 'Syphra ガイド',
  '認証バッジ', 'プロフィール編集', '氏名', 'ユーザー名', '自己紹介', '電話番号', 'メール',
  'フォロー', 'フォロー中', 'フォロワー', 'メッセージ', '共有', 'リンクをコピー', '固定', '解除', 'ミュート', '解除',
  'ブロック', '報告', 'アクティブなセッション', 'テーマとダークモード',
  'メディアとキャッシュ', '保存した投稿',
  'Syphra サポート', '不具合や違反を報告', '規約とプライバシー',
  'アプリの言語と地域', '言語または国を検索...', '言語を更新しました',
  'パスワードをお忘れですか？', 'パスワード再設定', 'コード送信', 'メール確認', '確認コード',
  '新しいパスワード', 'パスワード確認', '再設定', '2段階認証 (2FA)', 'チャットロック',
  'ロックをオフ', '2FAをオフ', '復旧メール', 'コード変更', '自動ロック',
  '自動削除チャット', '通知はまだありません', 'ストーリー反応', '新しいフォロワー', '新しいコメント',
  'セキュリティ警告', 'システム更新', 'このメールのアカウントは見つかりません。',
  'リセットコードを送信しました！', '確認コードを送信しました！',
  'メールが確認されました！', 'プロフィールを更新しました！', 'リンクをコピーしました！',
  '保存しました！', 'ストーリーを投稿しました！', 'コピーしました！', '設定を保存しました',
  'デフォルト', 'クイーン', '吹き出しスタイル', 'チャットテーマ', 'オン', 'オフ', '保護中', '標準',
];

const KO_ROW: Row = [
  '홈', '메시지', '릴스', '프로필', '설정', '언어', '검색', '취소', '저장', '닫기',
  '확인', '삭제', '편집', '뒤로', '다음', '완료', '전송', '재시도', '로딩 중...', '로그인',
  '회원가입', '로그아웃', '계정', '알림', '개인정보 및 보안', '기기', '채팅 설정',
  '데이터 및 저장소', '저장됨', '질문하기', '문제 신고', 'Syphra 가이드',
  '블루 틱 인증', '프로필 편집', '이름', '사용자 이름', '소개', '전화번호', '이메일',
  '팔로우', '팔로잉', '팔로워', '메시지', '공유', '링크 복사', '고정', '해제', '음소거', '해제',
  '차단', '신고', '활성 세션 및 로그', '테마 및 다크 모드',
  '미디어 및 캐시', '저장된 게시물',
  'Syphra 고객센터', '버그 및 신고', '규칙 및 개인정보',
  '앱 언어 및 지역', '언어 또는 국가 검색...', '언어가 변경되었습니다',
  '비밀번호를 잊으셨나요?', '비밀번호 재설정', '코드 전송', '이메일 인증', '인증 코드',
  '새 비밀번호', '비밀번호 확인', '재설정', '2단계 인증 (2FA)', '채팅 잠금',
  '잠금 끄기', '2FA 끄기', '복구 이메일', '코드 변경', '자동 잠금',
  '자동 삭제 채팅', '알림이 없습니다', '스토리 반응', '새 팔로워', '새 댓글',
  '보안 경고', '시스템 업데이트', '이 이메일로 등록된 계정이 없습니다.',
  '재설정 코드가 전송되었습니다!', '인증 코드가 전송되었습니다!',
  '이메일이 인증되었습니다!', '프로필이 업데이트되었습니다!', '링크가 복사되었습니다!',
  '저장되었습니다!', '스토리가 업로드되었습니다!', '복사되었습니다!', '설정이 저장되었습니다',
  '기본', '퀸', '말풍선 스타일', '채팅 테마', '켜짐', '꺼짐', '보호됨', '표준',
];

const FA_ROW: Row = [
  'خانه', 'پیام‌ها', 'ریلز', 'پروفایل', 'تنظیمات', 'زبان', 'جستجو', 'لغو', 'ذخیره', 'بستن',
  'تأیید', 'حذف', 'ویرایش', 'بازگشت', 'بعدی', 'انجام شد', 'ارسال', 'تلاش مجدد', 'در حال بارگذاری...', 'ورود',
  'ثبت‌نام', 'خروج', 'حساب', 'اعلان‌ها', 'حریم خصوصی و امنیت', 'دستگاه‌ها', 'تنظیمات گفتگو',
  'داده و حافظه', 'ذخیره‌شده‌ها', 'پرسش سؤال', 'گزارش مشکل', 'راهنمای Syphra',
  'تیک آبی', 'ویرایش پروفایل', 'نام کامل', 'نام کاربری', 'بیو', 'شماره تلفن', 'ایمیل',
  'دنبال کردن', 'دنبال‌شده', 'دنبال‌کننده', 'پیام', 'اشتراک‌گذاری', 'کپی لینک', 'سنجاق', 'لغو سنجاق', 'بی‌صدا', 'با صدا',
  'مسدود کردن', 'گزارش', 'نشست‌های فعال', 'پوسته و حالت تیره',
  'مدیریت کش و رسانه', 'پست‌های ذخیره‌شده',
  'پشتیبانی Syphra', 'گزارش خطا', 'قوانین و حریم خصوصی',
  'زبان و منطقه برنامه', 'جستجوی زبان یا کشور...', 'زبان به‌روزرسانی شد',
  'رمز را فراموش کرده‌اید؟', 'بازنشانی رمز عبور', 'ارسال کد', 'تأیید ایمیل', 'کد تأیید',
  'رمز عبور جدید', 'تأیید رمز', 'بازنشانی', 'احراز هویت دومرحله‌ای (2FA)', 'قفل گفتگو',
  'خاموش کردن قفل', 'غیرفعال کردن 2FA', 'ایمیل بازیابی', 'تغییر رمز', 'قفل خودکار',
  'گفتگوهای خودحذف', 'هنوز اعلانی نیست', 'واکنش به استوری', 'دنبال‌کننده جدید', 'نظر جدید',
  'هشدار امنیتی', 'به‌روزرسانی', 'حسابی با این ایمیل پیدا نشد.',
  'کد بازنشانی ارسال شد!', 'کد تأیید ارسال شد!',
  'ایمیل تأیید و متصل شد!', 'پروفایل به‌روز شد!', 'لینک کپی شد!',
  'ذخیره شد!', 'استوری بارگذاری شد!', 'کپی شد!', 'تنظیمات ذخیره شد',
  'پیش‌فرض', 'ملکه', 'سبک حباب', 'پوسته گفتگو', 'روشن', 'خاموش', 'محافظت‌شده', 'معمولی',
];

const COMPACT_LANG_OVERRIDES: Record<string, Partial<Record<(typeof I18N_KEYS)[number], string>>> = {
  it: {
    Home: 'Home', Inbox: 'Messaggi', Reels: 'Reels', Profile: 'Profilo', Settings: 'Impostazioni',
    Language: 'Lingua', Search: 'Cerca', Cancel: 'Annulla', Save: 'Salva', Close: 'Chiudi',
    Account: 'Account', Notifications: 'Notifiche', 'Privacy and Security': 'Privacy e Sicurezza',
    Devices: 'Dispositivi', 'Chat Settings': 'Impostazioni Chat', 'Log Out': 'Esci',
    'App language & region': 'Lingua e regione', 'Language updated': 'Lingua aggiornata',
    'Forgot Password?': 'Password dimenticata?', 'Send Code': 'Invia codice', Default: 'Predefinito', Queen: 'Regina',
  },
  ms: {
    Home: 'Utama', Inbox: 'Peti Masuk', Reels: 'Reels', Profile: 'Profil', Settings: 'Tetapan',
    Language: 'Bahasa', Search: 'Cari', Cancel: 'Batal', Save: 'Simpan', Close: 'Tutup',
    Account: 'Akaun', Notifications: 'Pemberitahuan', 'Privacy and Security': 'Privasi & Keselamatan',
    Devices: 'Peranti', 'Chat Settings': 'Tetapan Sembang', 'Log Out': 'Log Keluar',
    'App language & region': 'Bahasa & rantau aplikasi', 'Language updated': 'Bahasa dikemas kini',
    'Forgot Password?': 'Lupa Kata Laluan?', 'Send Code': 'Hantar Kod', Default: 'Lalai', Queen: 'Ratu',
  },
  th: {
    Home: 'หน้าแรก', Inbox: 'กล่องข้อความ', Reels: 'รีลส์', Profile: 'โปรไฟล์', Settings: 'การตั้งค่า',
    Language: 'ภาษา', Search: 'ค้นหา', Cancel: 'ยกเลิก', Save: 'บันทึก', Close: 'ปิด',
    Account: 'บัญชี', Notifications: 'การแจ้งเตือน', 'Privacy and Security': 'ความเป็นส่วนตัวและความปลอดภัย',
    Devices: 'อุปกรณ์', 'Chat Settings': 'ตั้งค่าแชท', 'Log Out': 'ออกจากระบบ',
    'App language & region': 'ภาษาและภูมิภาค', 'Language updated': 'อัปเดตภาษาแล้ว',
    'Forgot Password?': 'ลืมรหัสผ่าน?', 'Send Code': 'ส่งรหัส', Default: 'ค่าเริ่มต้น', Queen: 'ควีน',
  },
  vi: {
    Home: 'Trang chủ', Inbox: 'Hộp thư', Reels: 'Reels', Profile: 'Hồ sơ', Settings: 'Cài đặt',
    Language: 'Ngôn ngữ', Search: 'Tìm kiếm', Cancel: 'Hủy', Save: 'Lưu', Close: 'Đóng',
    Account: 'Tài khoản', Notifications: 'Thông báo', 'Privacy and Security': 'Quyền riêng tư & Bảo mật',
    Devices: 'Thiết bị', 'Chat Settings': 'Cài đặt chat', 'Log Out': 'Đăng xuất',
    'App language & region': 'Ngôn ngữ & khu vực', 'Language updated': 'Đã cập nhật ngôn ngữ',
    'Forgot Password?': 'Quên mật khẩu?', 'Send Code': 'Gửi mã', Default: 'Mặc định', Queen: 'Nữ hoàng',
  },
  fil: {
    Home: 'Home', Inbox: 'Inbox', Reels: 'Reels', Profile: 'Profile', Settings: 'Mga Setting',
    Language: 'Wika', Search: 'Maghanap', Cancel: 'Kanselahin', Save: 'I-save', Close: 'Isara',
    Account: 'Account', Notifications: 'Mga Abiso', 'Privacy and Security': 'Privacy at Seguridad',
    Devices: 'Mga Device', 'Chat Settings': 'Settings ng Chat', 'Log Out': 'Mag-log out',
    'App language & region': 'Wika at rehiyon ng app', 'Language updated': 'Na-update ang wika',
    'Forgot Password?': 'Nakalimutan ang password?', 'Send Code': 'Magpadala ng code', Default: 'Default', Queen: 'Reyna',
  },
  nl: {
    Home: 'Start', Inbox: 'Inbox', Reels: 'Reels', Profile: 'Profiel', Settings: 'Instellingen',
    Language: 'Taal', Search: 'Zoeken', Cancel: 'Annuleren', Save: 'Opslaan', Close: 'Sluiten',
    Account: 'Account', Notifications: 'Meldingen', 'Privacy and Security': 'Privacy & Beveiliging',
    Devices: 'Apparaten', 'Chat Settings': 'Chatinstellingen', 'Log Out': 'Uitloggen',
    'App language & region': 'Taal & regio', 'Language updated': 'Taal bijgewerkt',
    'Forgot Password?': 'Wachtwoord vergeten?', 'Send Code': 'Stuur code', Default: 'Standaard', Queen: 'Koningin',
  },
  pl: {
    Home: 'Główna', Inbox: 'Wiadomości', Reels: 'Rolki', Profile: 'Profil', Settings: 'Ustawienia',
    Language: 'Język', Search: 'Szukaj', Cancel: 'Anuluj', Save: 'Zapisz', Close: 'Zamknij',
    Account: 'Konto', Notifications: 'Powiadomienia', 'Privacy and Security': 'Prywatność i bezpieczeństwo',
    Devices: 'Urządzenia', 'Chat Settings': 'Ustawienia czatu', 'Log Out': 'Wyloguj',
    'App language & region': 'Język i region', 'Language updated': 'Zaktualizowano język',
    'Forgot Password?': 'Nie pamiętasz hasła?', 'Send Code': 'Wyślij kod', Default: 'Domyślny', Queen: 'Królowa',
  },
  sv: {
    Home: 'Hem', Inbox: 'Inkorg', Reels: 'Reels', Profile: 'Profil', Settings: 'Inställningar',
    Language: 'Språk', Search: 'Sök', Cancel: 'Avbryt', Save: 'Spara', Close: 'Stäng',
    Account: 'Konto', Notifications: 'Aviseringar', 'Privacy and Security': 'Integritet & säkerhet',
    Devices: 'Enheter', 'Chat Settings': 'Chattinställningar', 'Log Out': 'Logga ut',
    'App language & region': 'Språk & region', 'Language updated': 'Språk uppdaterat', Default: 'Standard', Queen: 'Drottning',
  },
  no: {
    Home: 'Hjem', Inbox: 'Innboks', Reels: 'Reels', Profile: 'Profil', Settings: 'Innstillinger',
    Language: 'Språk', Search: 'Søk', Cancel: 'Avbryt', Save: 'Lagre', Close: 'Lukk',
    Account: 'Konto', Notifications: 'Varsler', 'Log Out': 'Logg ut', 'Language updated': 'Språk oppdatert',
  },
  da: {
    Home: 'Hjem', Inbox: 'Indbakke', Reels: 'Reels', Profile: 'Profil', Settings: 'Indstillinger',
    Language: 'Sprog', Search: 'Søg', Cancel: 'Annuller', Save: 'Gem', Close: 'Luk',
    Account: 'Konto', Notifications: 'Notifikationer', 'Log Out': 'Log ud', 'Language updated': 'Sprog opdateret',
  },
  fi: {
    Home: 'Koti', Inbox: 'Saapuneet', Reels: 'Reels', Profile: 'Profiili', Settings: 'Asetukset',
    Language: 'Kieli', Search: 'Hae', Cancel: 'Peruuta', Save: 'Tallenna', Close: 'Sulje',
    Account: 'Tili', Notifications: 'Ilmoitukset', 'Log Out': 'Kirjaudu ulos', 'Language updated': 'Kieli päivitetty',
  },
  el: {
    Home: 'Αρχική', Inbox: 'Μηνύματα', Reels: 'Reels', Profile: 'Προφίλ', Settings: 'Ρυθμίσεις',
    Language: 'Γλώσσα', Search: 'Αναζήτηση', Cancel: 'Ακύρωση', Save: 'Αποθήκευση', Close: 'Κλείσιμο',
    Account: 'Λογαριασμός', Notifications: 'Ειδοποιήσεις', 'Log Out': 'Αποσύνδεση', 'Language updated': 'Η γλώσσα ενημερώθηκε',
  },
  uk: {
    Home: 'Головна', Inbox: 'Чати', Reels: 'Рілс', Profile: 'Профіль', Settings: 'Налаштування',
    Language: 'Мова', Search: 'Пошук', Cancel: 'Скасувати', Save: 'Зберегти', Close: 'Закрити',
    Account: 'Акаунт', Notifications: 'Сповіщення', 'Log Out': 'Вийти', 'Language updated': 'Мову оновлено',
  },
  ro: {
    Home: 'Acasă', Inbox: 'Mesaje', Reels: 'Reels', Profile: 'Profil', Settings: 'Setări',
    Language: 'Limbă', Search: 'Caută', Cancel: 'Anulează', Save: 'Salvează', Close: 'Închide',
    Account: 'Cont', Notifications: 'Notificări', 'Log Out': 'Deconectare', 'Language updated': 'Limba actualizată',
  },
  sw: {
    Home: 'Nyumbani', Inbox: 'Ujumbe', Reels: 'Reels', Profile: 'Wasifu', Settings: 'Mipangilio',
    Language: 'Lugha', Search: 'Tafuta', Cancel: 'Ghairi', Save: 'Hifadhi', Close: 'Funga',
    Account: 'Akaunti', Notifications: 'Arifa', 'Log Out': 'Toka', 'Language updated': 'Lugha imesasishwa',
  },
  ne: {
    Home: 'गृह', Inbox: 'इनबक्स', Reels: 'रिल्स', Profile: 'प्रोफाइल', Settings: 'सेटिङ्स',
    Language: 'भाषा', Search: 'खोज्नुहोस्', Cancel: 'रद्द', Save: 'सेभ', Close: 'बन्द',
    Account: 'खाता', Notifications: 'सूचनाहरू', 'Log Out': 'लग आउट', 'Language updated': 'भाषा अपडेट भयो',
  },
  si: {
    Home: 'මුල් පිටුව', Inbox: 'එන ලිපි', Reels: 'රීල්ස්', Profile: 'පැතිකඩ', Settings: 'සැකසුම්',
    Language: 'භාෂාව', Search: 'සොයන්න', Cancel: 'අවලංගු කරන්න', Save: 'සුරකින්න', Close: 'වසන්න',
    Account: 'ගිණුම', Notifications: 'දැනුම්දීම්', 'Log Out': 'ඉවත් වන්න', 'Language updated': 'භාෂාව යාවත්කාලීන විය',
  },
  ta: {
    Home: 'முகப்பு', Inbox: 'செய்திகள்', Reels: 'ரீல்ஸ்', Profile: 'சுயவிவரம்', Settings: 'அமைப்புகள்',
    Language: 'மொழி', Search: 'தேடு', Cancel: 'ரத்து', Save: 'சேமி', Close: 'மூடு',
    Account: 'கணக்கு', Notifications: 'அறிவிப்புகள்', 'Log Out': 'வெளியேறு', 'Language updated': 'மொழி புதுப்பிக்கப்பட்டது',
  },
  te: {
    Home: 'హోమ్', Inbox: 'ఇన్‌బాక్స్', Reels: 'రీల్స్', Profile: 'ప్రొఫైల్', Settings: 'సెట్టింగ్స్',
    Language: 'భాష', Search: 'వెతకండి', Cancel: 'రద్దు', Save: 'సేవ్', Close: 'మూసివేయి',
    Account: 'ఖాతా', Notifications: 'నోటిఫికేషన్లు', 'Log Out': 'లాగ్ అవుట్', 'Language updated': 'భాష నవీకరించబడింది',
  },
  gu: {
    Home: 'હોમ', Inbox: 'ઇનબોક્સ', Reels: 'રીલ્સ', Profile: 'પ્રોફાઇલ', Settings: 'સેટિંગ્સ',
    Language: 'ભાષા', Search: 'શોધો', Cancel: 'રદ કરો', Save: 'સાચવો', Close: 'બંધ',
    Account: 'ખાતું', Notifications: 'સૂચનાઓ', 'Log Out': 'લોગ આઉટ', 'Language updated': 'ભાષા અપડેટ થઈ',
  },
  mr: {
    Home: 'मुख्यपृष्ठ', Inbox: 'इनबॉक्स', Reels: 'रील्स', Profile: 'प्रोफाइल', Settings: 'सेटिंग्ज',
    Language: 'भाषा', Search: 'शोधा', Cancel: 'रद्द करा', Save: 'जतन करा', Close: 'बंद',
    Account: 'खाते', Notifications: 'सूचना', 'Log Out': 'लॉग आउट', 'Language updated': 'भाषा अद्यतनित झाली',
  },
  pa: {
    Home: 'ਹੋਮ', Inbox: 'ਇਨਬਾਕਸ', Reels: 'ਰੀਲਜ਼', Profile: 'ਪ੍ਰੋਫ਼ਾਈਲ', Settings: 'ਸੈਟਿੰਗਾਂ',
    Language: 'ਭਾਸ਼ਾ', Search: 'ਖੋਜੋ', Cancel: 'ਰੱਦ ਕਰੋ', Save: 'ਸੰਭਾਲੋ', Close: 'ਬੰਦ',
    Account: 'ਖਾਤਾ', Notifications: 'ਸੂਚਨਾਵਾਂ', 'Log Out': 'ਲਾਗ ਆਉਟ', 'Language updated': 'ਭਾਸ਼ਾ ਅੱਪਡੇਟ ਹੋ ਗਈ',
  },
};

const ZH_TW_ROW: Row = [
  '首頁', '訊息', 'Reels', '個人檔案', '設定', '語言', '搜尋', '取消', '儲存', '關閉',
  '確認', '刪除', '編輯', '返回', '下一步', '完成', '傳送', '重試', '載入中...', '登入',
  '註冊', '登出', '帳號', '通知', '隱私與安全', '裝置', '聊天設定',
  '資料與儲存空間', '已儲存收藏', '提出問題', '回報問題', 'Syphra 說明與規範',
  '藍勾勾驗證', '編輯個人檔案', '全名', '使用者名稱', '個人簡介', '電話號碼', '電子郵件',
  '追蹤', '追蹤中', '粉絲', '傳訊息', '分享', '複製連結', '釘選', '取消釘選', '靜音', '取消靜音',
  '封鎖', '檢舉', '活躍工作階段與安全紀錄', '主題、深色模式與輸入框',
  '媒體最佳化與快取管理', '您儲存的貼文與資料夾',
  '聯絡 Syphra 支援中心', '檢舉濫用、帳號或錯誤', '規則與隱私權政策',
  '應用程式語言與地區', '搜尋語言或國家...', '語言已更新',
  '忘記密碼？', '重設帳號密碼', '傳送驗證碼', '驗證電子郵件', '驗證碼',
  '新密碼', '確認密碼', '重設密碼', '雙重驗證 (2FA)', '聊天鎖',
  '關閉聊天鎖', '停用 2FA', '備援電子郵件', '變更密碼', '自動鎖定',
  '閱後即焚聊天', '目前沒有通知', '限時動態回應', '新粉絲', '新留言',
  '安全警示', '系統更新', '找不到使用此電子郵件的帳號。',
  '密碼重設驗證碼已寄出！請檢查信箱。', '驗證碼已寄出！請檢查信箱。',
  '電子郵件已驗證並連結至您的帳號！', '個人資料已更新！', '連結已複製！',
  '已儲存至收藏！', '限時動態已上傳！', '已複製到剪貼簿！', '設定已儲存',
  '預設', '女王', '氣泡樣式', '聊天主題', '開啟', '關閉', '已保護', '標準',
];

const FULL_ROWS: Record<string, Row> = {
  'bn-BD': BN_ROW,
  'bn-IN': BN_ROW,
  hi: HI_ROW,
  ur: UR_ROW,
  ar: AR_ROW,
  es: ES_ROW,
  fr: FR_ROW,
  de: DE_ROW,
  pt: PT_ROW,
  ru: RU_ROW,
  tr: TR_ROW,
  id: ID_ROW,
  'zh-CN': ZH_CN_ROW,
  'zh-TW': ZH_TW_ROW,
  ja: JA_ROW,
  ko: KO_ROW,
  fa: FA_ROW,
};

const compiledCache = new Map<string, Map<string, string>>();

export function getDictionaryForLanguage(code: string): Map<string, string> {
  if (code === 'en') return new Map();
  const cached = compiledCache.get(code);
  if (cached) return cached;

  const map = new Map<string, string>();
  const row = FULL_ROWS[code];
  if (row) {
    for (let i = 0; i < I18N_KEYS.length; i++) {
      const val = row[i];
      if (val) map.set(I18N_KEYS[i], val);
    }
  }
  const overrides = COMPACT_LANG_OVERRIDES[code];
  if (overrides) {
    Object.entries(overrides).forEach(([k, v]) => {
      if (v) map.set(k, v);
    });
  }
  // Full 100%-coverage native dictionary for Bangla (Bangladesh & India)
  if (code === 'bn-BD' || code === 'bn-IN') {
    Object.entries(BN_FULL_DICT).forEach(([k, v]) => {
      map.set(k, v);
    });
  }
  // Build case-insensitive index so uppercase headers / title-cased buttons match too!
  const entries = Array.from(map.entries());
  for (const [k, v] of entries) {
    const lc = `__lc__:${k.toLowerCase()}`;
    if (!map.has(lc)) map.set(lc, v);
  }
  compiledCache.set(code, map);
  return map;
}
