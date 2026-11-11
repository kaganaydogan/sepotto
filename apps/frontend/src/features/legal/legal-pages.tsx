import type { ReactNode } from 'react'

/**
 * Kullanım Koşulları ve Aydınlatma Metni (kayıt formu ve alt bilgi).
 * TASLAK: yayına almadan önce bir hukukçu onaylamalı (karar tablosu #15).
 * Köşeli parantezli yerler site bilgisiyle doldurulacak.
 */
function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="mx-auto max-w-2xl space-y-6 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
      <LegalDraftNote />
    </article>
  )
}

/** Metinler hukuk birimi onayına kadar taslak (karar tablosu #15). */
export function LegalDraftNote() {
  return (
    <p className="border-t pt-4 text-xs text-muted-foreground">
      Taslak metindir; bir hukukçu tarafından onaylandıktan sonra kesinleşecektir.
    </p>
  )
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
          İlan Platformu, üyelerin kişisel eşya, vasıta, emlak ve benzeri ilanlarını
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
        6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) uyarınca, veri sorumlusu sıfatıyla site yönetimi olarak
        İlan Platformu kapsamında işlenen kişisel verileriniz hakkında sizi bilgilendiririz.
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
          isteme gibi haklara sahipsiniz. Başvurularınızı [KVKK başvuru adresi] üzerinden iletebilirsiniz.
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
