import {
  ArchiveIcon,
  BanIcon,
  DatabaseIcon,
  EyeIcon,
  FileTextIcon,
  InfoIcon,
  MessagesSquareIcon,
  ScaleIcon,
  ShieldCheckIcon,
  TargetIcon,
  UserCheckIcon,
  UserIcon,
  type LucideIcon,
} from 'lucide-react'
import { BRAND } from '@/lib/brand'

/**
 * Kullanım Koşulları ve Aydınlatma Metni'nin sözleri (karar tablosu #15). Sayfa ve Kayıt Ol penceresi aynı metni
 * gösterir; görünüm legal-pages.tsx'te. Site ve ürün adı `lib/brand.ts`'den gelir.
 * Metin değişirse LEGAL_UPDATED tarihi de güncellenir.
 */
export const LEGAL_UPDATED = '11 Kasım 2026'

export interface LegalSection {
  /** Adresteki bölüm bağlantısı (#yasakli-ilanlar) */
  id: string
  title: string
  icon: LucideIcon
  text?: string
  items?: string[]
  /** Metnin giriş yazısı: sayfada ilk bölüm olarak, Kayıt Ol penceresinde başlıksız durur */
  intro?: boolean
  /** Maddeler yasak bildirir: sayfada kırmızı işaretli kutularla gösterilir */
  forbidden?: boolean
}

export interface LegalDoc {
  title: string
  path: string
  sections: LegalSection[]
}

export const TERMS: LegalDoc = {
  title: 'Kullanım Koşulları',
  path: '/kullanim-kosullari',
  sections: [
    {
      id: 'kapsam',
      title: '1. Kapsam',
      icon: FileTextIcon,
      text: `${BRAND.product}, ${BRAND.organization} üyelerinin kişisel eşya, vasıta, emlak ve benzeri ilanlarını birbirleriyle paylaşması için sunulur. Ticari faaliyet amacıyla kullanılamaz.`,
    },
    {
      id: 'hesap',
      title: '2. Hesap',
      icon: UserIcon,
      items: [
        'Yalnız e-posta adresiyle başvurulabilir; hesap yönetici onayından sonra açılır.',
        'Hesap kişiseldir. Şifrenizi kimseyle paylaşmayın; hesabınızla yapılan işlemlerden siz sorumlusunuz.',
        'Kurallara aykırı kullanımda hesap askıya alınabilir.',
      ],
    },
    {
      id: 'yasakli-ilanlar',
      title: '3. Yasaklı ilanlar',
      icon: BanIcon,
      forbidden: true,
      items: [
        'İlaç, tıbbi malzeme ve cihazlar',
        'Silah ve benzeri tehlikeli ürünler',
        'Kişisel ya da gizli bilgi içeren her türlü içerik',
        'Size ait olmayan eşya',
        'Yasalara aykırı, yanıltıcı veya başkasının haklarını ihlal eden her türlü ilan',
      ],
    },
    {
      id: 'onay-ve-denetim',
      title: '4. Onay ve denetim',
      icon: ShieldCheckIcon,
      text: 'Her ilan moderatör onayından sonra yayımlanır. Kurallara aykırı ilanlar gerekçe belirtilerek reddedilebilir veya yayından kaldırılabilir. Uygunsuz gördüğünüz ilanları "Şikâyet Et" ile bildirebilirsiniz.',
    },
    {
      id: 'mesajlasma',
      title: '5. Mesajlaşma ve davranış',
      icon: MessagesSquareIcon,
      text: 'Mesajlaşma yalnız ilanla ilgili iletişim içindir. Hakaret, taciz, istenmeyen toplu mesaj ve kişisel verilerin izinsiz paylaşımı yasaktır.',
    },
    {
      id: 'sorumluluk',
      title: '6. Sorumluluk',
      icon: ScaleIcon,
      text: 'Alışveriş ilan sahibi ile alıcı arasında gerçekleşir. Site, ilan içeriklerinin doğruluğundan ve taraflar arasındaki alışverişin sonucundan sorumlu değildir.',
    },
  ],
}

export const PRIVACY: LegalDoc = {
  title: 'Aydınlatma Metni',
  path: '/aydinlatma-metni',
  sections: [
    {
      id: 'giris',
      title: 'Giriş',
      icon: InfoIcon,
      intro: true,
      text: `6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) uyarınca, veri sorumlusu sıfatıyla ${BRAND.organization} olarak ${BRAND.product} kapsamında işlenen kişisel verileriniz hakkında sizi bilgilendiririz.`,
    },
    {
      id: 'islenen-veriler',
      title: 'İşlenen veriler',
      icon: DatabaseIcon,
      items: [
        'Kimlik ve iletişim: ad, soyad, e-posta; isteğe bağlı olarak telefon',
        'Platform kullanımı: ilanlar, fotoğraflar, mesajlar, favoriler, şikâyetler',
        'İşlem güvenliği: oturum kayıtları ve yönetim işlemleri geçmişi',
      ],
    },
    {
      id: 'isleme-amaclari',
      title: 'İşleme amaçları',
      icon: TargetIcon,
      text: 'Hesabınızın oluşturulması ve doğrulanması, ilan ve mesajlaşma hizmetinin sunulması, kurallara aykırı içeriklerin denetlenmesi ve platform güvenliğinin sağlanması.',
    },
    {
      id: 'kimler-gorebilir',
      title: 'Kimler görebilir?',
      icon: EyeIcon,
      text: 'Diğer üyeler ilanlarınızda yalnız adınızı, soyadınızın baş harfini ve üyelik tarihinizi görür. Telefon numaranız yalnız siz izin verirseniz görünür. Şifreniz geri döndürülemez biçimde saklanır; yöneticiler dahil kimse göremez.',
    },
    {
      id: 'aktarim-ve-saklama',
      title: 'Aktarım ve saklama',
      icon: ArchiveIcon,
      text: 'Verileriniz üçüncü kişilere aktarılmaz; yasal zorunluluk hâlleri saklıdır. Verileriniz sitenin kişisel veri saklama ve imha politikasında belirtilen süre boyunca saklanır.',
    },
    {
      id: 'haklariniz',
      title: 'Haklarınız',
      icon: UserCheckIcon,
      text: `KVKK'nın 11. maddesi uyarınca verilerinizin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini isteme gibi haklara sahipsiniz. Başvurularınızı yazılı olarak veya kayıtlı elektronik posta (KEP), güvenli elektronik imza ya da sitede kayıtlı e-posta adresiniz aracılığıyla veri sorumlusu ${BRAND.organization} yönetimine iletebilirsiniz.`,
    },
  ],
}

export const LEGAL_DOCS = [TERMS, PRIVACY]
