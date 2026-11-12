import type { ReactNode } from 'react'
import { BRAND } from '@/lib/brand'

/**
 * Kullanım Koşulları ve Aydınlatma Metni (kayıt formu ve alt bilgi). Karar tablosu #15.
 * Site ve ürün adı `lib/brand.ts`'den gelir. Metin değişirse LEGAL_UPDATED tarihi de güncellenir.
 */
const LEGAL_UPDATED = '11 Kasım 2026'

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl space-y-6 rounded-2xl bg-card p-6 text-sm leading-relaxed ring-1 ring-border sm:p-10">
      <header className="space-y-1 border-b pb-5">
        <p className="text-xs font-semibold tracking-wide text-primary/70 uppercase">{BRAND.product}</p>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
      </header>
      {children}
      <LegalUpdatedNote />
    </article>
  )
}

/** Metnin son güncellenme tarihi (sayfanın ve Kayıt Ol penceresinin altında). */
export function LegalUpdatedNote() {
  return <p className="border-t pt-4 text-xs text-muted-foreground">Son güncelleme: {LEGAL_UPDATED}</p>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  )
}

/** Kullanım Koşulları metni (sayfada ve Kayıt Ol penceresinde kullanılır). */
export function TermsContent() {
  return (
    <>
      <Section title="1. Kapsam">
        <p>
          {BRAND.product}, {BRAND.organization} üyelerinin kişisel eşya, vasıta, emlak ve benzeri ilanlarını
          birbirleriyle paylaşması için sunulur. Ticari faaliyet amacıyla kullanılamaz.
        </p>
      </Section>
      <Section title="2. Hesap">
        <ul className="list-disc space-y-1 pl-5">
          <li>Yalnız e-posta adresiyle başvurulabilir; hesap yönetici onayından sonra açılır.</li>
          <li>Hesap kişiseldir. Şifrenizi kimseyle paylaşmayın; hesabınızla yapılan işlemlerden siz sorumlusunuz.</li>
          <li>Kurallara aykırı kullanımda hesap askıya alınabilir.</li>
        </ul>
      </Section>
      <Section title="3. Yasaklı ilanlar">
        <ul className="list-disc space-y-1 pl-5">
          <li>İlaç, tıbbi malzeme ve cihazlar</li>
          <li>Silah ve benzeri tehlikeli ürünler</li>
          <li>Kişisel ya da gizli bilgi içeren her türlü içerik</li>
          <li>Size ait olmayan eşya</li>
          <li>Yasalara aykırı, yanıltıcı veya başkasının haklarını ihlal eden her türlü ilan</li>
        </ul>
      </Section>
      <Section title="4. Onay ve denetim">
        <p>
          Her ilan moderatör onayından sonra yayımlanır. Kurallara aykırı ilanlar gerekçe belirtilerek reddedilebilir
          veya yayından kaldırılabilir. Uygunsuz gördüğünüz ilanları &quot;Şikâyet Et&quot; ile bildirebilirsiniz.
        </p>
      </Section>
      <Section title="5. Mesajlaşma ve davranış">
        <p>
          Mesajlaşma yalnız ilanla ilgili iletişim içindir. Hakaret, taciz, istenmeyen toplu mesaj ve kişisel verilerin
          izinsiz paylaşımı yasaktır.
        </p>
      </Section>
      <Section title="6. Sorumluluk">
        <p>
          Alışveriş ilan sahibi ile alıcı arasında gerçekleşir. Site, ilan içeriklerinin doğruluğundan ve taraflar
          arasındaki alışverişin sonucundan sorumlu değildir.
        </p>
      </Section>
    </>
  )
}

/** Aydınlatma Metni (sayfada ve Kayıt Ol penceresinde kullanılır). */
export function PrivacyNoticeContent() {
  return (
    <>
      <p>
        6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) uyarınca, veri sorumlusu sıfatıyla {BRAND.organization} olarak{' '}
        {BRAND.product} kapsamında işlenen kişisel verileriniz hakkında sizi bilgilendiririz.
      </p>
      <Section title="İşlenen veriler">
        <ul className="list-disc space-y-1 pl-5">
          <li>Kimlik ve iletişim: ad, soyad, e-posta; isteğe bağlı olarak telefon</li>
          <li>Platform kullanımı: ilanlar, fotoğraflar, mesajlar, favoriler, şikâyetler</li>
          <li>İşlem güvenliği: oturum kayıtları ve yönetim işlemleri geçmişi</li>
        </ul>
      </Section>
      <Section title="İşleme amaçları">
        <p>
          Hesabınızın oluşturulması ve doğrulanması, ilan ve mesajlaşma hizmetinin
          sunulması, kurallara aykırı içeriklerin denetlenmesi ve platform güvenliğinin sağlanması.
        </p>
      </Section>
      <Section title="Kimler görebilir?">
        <p>
          Diğer üyeler ilanlarınızda yalnız adınızı, soyadınızın baş harfini ve üyelik tarihinizi görür. Telefon
          numaranız yalnız siz izin verirseniz görünür. Şifreniz geri döndürülemez biçimde saklanır; yöneticiler dahil
          kimse göremez.
        </p>
      </Section>
      <Section title="Aktarım ve saklama">
        <p>
          Verileriniz üçüncü kişilere aktarılmaz; yasal zorunluluk hâlleri saklıdır. Verileriniz sitenin kişisel veri
          saklama ve imha politikasında belirtilen süre boyunca saklanır.
        </p>
      </Section>
      <Section title="Haklarınız">
        <p>
          KVKK'nın 11. maddesi uyarınca verilerinizin işlenip işlenmediğini öğrenme, düzeltilmesini veya silinmesini
          isteme gibi haklara sahipsiniz. Başvurularınızı yazılı olarak veya kayıtlı elektronik posta (KEP), güvenli
          elektronik imza ya da sitede kayıtlı e-posta adresiniz aracılığıyla veri sorumlusu {BRAND.organization}{' '}
          yönetimine iletebilirsiniz.
        </p>
      </Section>
    </>
  )
}

export function TermsPage() {
  return (
    <LegalPage title="Kullanım Koşulları">
      <TermsContent />
    </LegalPage>
  )
}

export function PrivacyNoticePage() {
  return (
    <LegalPage title="Aydınlatma Metni">
      <PrivacyNoticeContent />
    </LegalPage>
  )
}
