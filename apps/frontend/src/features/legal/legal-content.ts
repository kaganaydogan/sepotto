import { LEGAL_VERSION } from '@sepotto/shared'
import { COOKIES_LINK, DISTANCE_SALES_LINK, PRE_INFO_LINK, PRIVACY_LINK, SALES_LINK, TERMS_LINK } from '@/app/layouts/legal-links'
import { BRAND } from '@/lib/brand'

/**
 * Yasal metinlerin sözleri (karar #15, #77). Altı belge: Kullanım Koşulları, Aydınlatma Metni, Çerez Politikası, Satış ve
 * İade Koşulları; sipariş öncesi onaylanan Ön Bilgilendirme Formu ve Mesafeli Satış Sözleşmesi (Sepetim'deki onay kutuları). Sayfa (legal-pages.tsx) ve Kayıt Ol penceresi (legal-dialog.tsx) aynı metni `LegalArticle` ile gösterir.
 *
 * Metin değişirse `LEGAL_VERSION` (packages/shared/src/legal.ts) ileri alınır: "Son güncelleme" ondan okunur, yeni kayıtlar o
 * sürümü kabul etmiş olarak yazılır. Metinde HTML yok; bağlantı `[görünen yazı](/yol)` biçimindedir, destek adresi kendiliğinden
 * bağlantı olur (legal-article.tsx › RichText). Kural değişirse İlan Ver'deki "İlan kuralları" penceresi (editor-shell.tsx) ve
 * moderatörün inceleme ölçütleri de birlikte güncellenir.
 */

/** "9 Aralık 2026" */
export const LEGAL_UPDATED = new Date(`${LEGAL_VERSION}T12:00:00`).toLocaleDateString('tr-TR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})

/** Kalın bir terimle başlayan madde ("Üye: …") */
export interface TermItem {
  term: string
  text: string
}

export interface LegalSection {
  /** Bölüm kimliği; adrese de yazılır (#yasakli-urunler) */
  id: string
  title: string
  /** Listeden önce gelen tek cümle */
  intro?: string
  paragraphs?: string[]
  items?: (string | TermItem)[]
  /** Maddeler yasak bildirir: kırmızı kutularla gösterilir */
  forbidden?: boolean
  table?: { caption: string; head: string[]; rows: string[][] }
  /** Tablo ya da listeden sonra gelen paragraflar */
  after?: string[]
}

export interface LegalDoc {
  title: string
  path: string
  /** Belge listesinde ve başlığın altında görünen tek satır */
  summary: string
  /** "Kısaca" kutusu: bağlayıcı değil, okuma kolaylığı */
  highlights: string[]
  sections: LegalSection[]
}

const MAIL = BRAND.supportEmail

export const TERMS: LegalDoc = {
  ...TERMS_LINK,
  summary: 'Üyelik, ilan kuralları ve tarafların sorumlulukları',
  highlights: [
    `${BRAND.name} bir pazaryeridir: ürünü satıcı satar, ${BRAND.name} satıcı ile alıcıyı buluşturur.`,
    'Her ilan yayına girmeden önce moderatör tarafından incelenir.',
    'Fotoğraf satılan ürünün kendisi olmalı; ilanda telefon, e-posta veya adres paylaşılmaz.',
    'Kurallara aykırı ilanlar kaldırılır, tekrarlanan ihlallerde hesap kapatılabilir.',
  ],
  sections: [
    {
      id: 'taraflar-ve-kapsam',
      title: 'Taraflar ve kapsam',
      paragraphs: [
        `Bu Kullanım Koşulları, ${BRAND.name} internet sitesinin ve ona bağlı hizmetlerin (birlikte "Platform") kullanımına ilişkin kuralları belirler. Platforma üye olan herkes bu koşulları kabul etmiş olur; üye olmadan Platformu ziyaret edenler de ilgili hükümlere uymakla yükümlüdür.`,
        "Satın alma ve iade süreçleri [Satış ve İade Koşulları](/satis-ve-iade)'nda, kişisel verilerin işlenmesi [Aydınlatma Metni](/aydinlatma-metni)'nde, çerezler [Çerez Politikası](/cerez-politikasi)'nda düzenlenmiştir. Bu belgeler Kullanım Koşulları'nın ayrılmaz parçasıdır.",
      ],
    },
    {
      id: 'tanimlar',
      title: 'Tanımlar',
      items: [
        { term: 'Üye', text: 'Platforma kayıt olmuş ve e-posta adresini doğrulamış kişi.' },
        { term: 'Satıcı', text: 'Platformda ilan yayımlayarak ürün satışa sunan üye.' },
        { term: 'Alıcı', text: 'Platformdaki bir ilandan sipariş veren üye.' },
        { term: 'İlan', text: 'Satıcının ürün için hazırladığı başlık, açıklama, fotoğraf, fiyat ve stok bilgilerinin tamamı.' },
        { term: 'Moderatör', text: `İlanları yayın öncesinde inceleyen ve kurallara aykırı içeriği kaldıran ${BRAND.name} yetkilisi.` },
      ],
    },
    {
      id: 'uyelik-ve-hesap',
      title: 'Üyelik ve hesap güvenliği',
      items: [
        'Üyelik için 18 yaşını doldurmuş olmak ve gerçek bilgilerle kayıt olmak gerekir.',
        'Hesap, e-posta adresinin size ait olduğu doğrulandıktan sonra açılır. Her kişi tek hesap kullanır.',
        'Hesap kişiseldir ve devredilemez. Şifrenizi kimseyle paylaşmayın; hesabınızla yapılan işlemlerden siz sorumlusunuz.',
        'Hesabınızın izinsiz kullanıldığından şüphelenirseniz şifrenizi hemen değiştirin ve bize bildirin.',
      ],
    },
    {
      id: 'platformun-rolu',
      title: `${BRAND.name}'nun rolü`,
      paragraphs: [
        `${BRAND.name}, 6563 sayılı Elektronik Ticaretin Düzenlenmesi Hakkında Kanun kapsamında aracı hizmet sağlayıcıdır. Platformdaki ürünlerin satıcısı ${BRAND.name} değil, ilanı yayımlayan satıcıdır; satış sözleşmesi satıcı ile alıcı arasında kurulur.`,
        `${BRAND.name} ilanları yayın öncesinde inceler ve kurallara aykırı içeriği kaldırır; ancak ilan içeriğinin doğruluğundan öncelikle satıcı sorumludur.`,
      ],
    },
    {
      id: 'ilan-kurallari',
      title: 'İlan verme kuralları',
      intro: 'İlanınız aşağıdaki kurallara uymalıdır. Uymayan ilanlar gerekçesiyle reddedilir.',
      items: [
        'Fotoğraflar satılan ürünün kendisine ait olmalıdır; katalog görseli, internetten alınmış ya da başka bir ürünün fotoğrafı kullanılamaz.',
        'Başlık, açıklama ve fotoğraflarda telefon numarası, e-posta, adres, sosyal medya hesabı veya başka bir siteye yönlendiren bilgi bulunamaz. İletişim Platform üzerinden kurulur.',
        'Ürünün durumu (sıfır veya ikinci el), markası, kusurları ve fiyatı doğru ve eksiksiz belirtilmelidir.',
        'Her ilan tek bir ürün içindir ve doğru kategoride yayımlanır. Aynı ürün için birden fazla ilan açılamaz.',
        'Stok bilgisi güncel tutulmalıdır; elinizde olmayan ürün satışa sunulamaz.',
      ],
    },
    {
      id: 'yasakli-urunler',
      title: 'Yasaklı ürünler',
      forbidden: true,
      intro: 'Aşağıdaki ürün ve içerikler Platformda satışa sunulamaz:',
      items: [
        'İlaç, reçeteli ürünler, tıbbi malzeme ve cihazlar',
        'Silah, mühimmat, patlayıcı ve benzeri tehlikeli ürünler',
        'Uyuşturucu ve uyarıcı maddeler, alkollü içki ve tütün ürünleri',
        'Sahte, taklit veya marka hakkını ihlal eden ürünler',
        'Çalıntı ürünler ve satma yetkiniz bulunmayan mallar',
        'Canlı hayvan',
        'Başkasının kişisel verisini veya gizli bilgisini içeren her türlü içerik',
        'Yasalara aykırı, yanıltıcı ya da başkasının haklarını ihlal eden her türlü ilan',
      ],
    },
    {
      id: 'inceleme-ve-yaptirimlar',
      title: 'İnceleme ve yaptırımlar',
      paragraphs: [
        'Her ilan yayına girmeden önce moderatör tarafından incelenir. Kurallara aykırı ilanlar gerekçe belirtilerek reddedilir; yayındaki ilanlar da aynı nedenle yayından kaldırılabilir. Uygunsuz gördüğünüz ilanları "Şikâyet Et" ile bize bildirebilirsiniz.',
        `Kuralların ağır ya da tekrarlanan ihlalinde ${BRAND.name}, önceden bildirimde bulunmaksızın hesabı askıya alabilir veya kapatabilir.`,
      ],
    },
    {
      id: 'saticinin-yukumlulukleri',
      title: 'Satıcının yükümlülükleri',
      items: [
        'İlandaki bilgilerin doğru olduğunu ve ürünü satmaya yetkili olduğunuzu kabul edersiniz.',
        "Siparişi ilanda belirtilen özelliklerle ve [Satış ve İade Koşulları](/satis-ve-iade)'nda yazılı sürelerde gönderirsiniz.",
        'Cayma ve iade taleplerini bu koşullara uygun biçimde karşılarsınız.',
        'Satışlarınızdan doğan vergi ve yasal yükümlülükler size aittir.',
      ],
    },
    {
      id: 'alicinin-yukumlulukleri',
      title: 'Alıcının yükümlülükleri',
      items: [
        'Sipariş verirken doğru teslimat bilgisi girersiniz.',
        "Ürünü teslim alırken kontrol eder, sorun varsa [Satış ve İade Koşulları](/satis-ve-iade)'ndaki süreler içinde bildirirsiniz.",
        `Platform dışında ödeme veya iletişim teklif eden ilanları bize bildirirsiniz; Platform dışında yapılan alışverişlerde ${BRAND.name}'nun koruması geçerli olmaz.`,
      ],
    },
    {
      id: 'mesajlasma-ve-davranis',
      title: 'Mesajlaşma ve davranış',
      paragraphs: [
        'Mesajlaşma yalnız ilan ve siparişle ilgili iletişim içindir. Hakaret, taciz, tehdit, istenmeyen toplu mesaj ve kişisel verilerin izinsiz paylaşımı yasaktır.',
      ],
    },
    {
      id: 'fikri-mulkiyet',
      title: 'Fikri mülkiyet',
      paragraphs: [
        `${BRAND.name} adı, logosu ve Platformun tasarımı ${BRAND.name}'ya aittir; izinsiz kullanılamaz.`,
        'İlanınıza yüklediğiniz fotoğraf ve metinlerin haklarının size ait olduğunu kabul edersiniz. Bu içeriklerin, ilan yayında kaldığı sürece Platformda gösterilmesine izin verirsiniz.',
      ],
    },
    {
      id: 'sorumlulugun-siniri',
      title: 'Sorumluluğun sınırı',
      paragraphs: [
        `${BRAND.name}, satıcı ile alıcı arasındaki satış sözleşmesinin tarafı değildir. Ürünün niteliği, teslimi ve iadesinden satıcı sorumludur. ${BRAND.name}, Platformun kesintisiz ve hatasız çalışması için gereken özeni gösterir; bakım ve teknik zorunluluklar nedeniyle hizmet geçici olarak durabilir.`,
      ],
    },
    {
      id: 'degisiklikler-ve-uyeligin-sona-ermesi',
      title: 'Değişiklikler ve üyeliğin sona ermesi',
      paragraphs: [
        `${BRAND.name} bu koşulları güncelleyebilir. Önemli değişiklikler yürürlüğe girmeden önce sitede duyurulur; güncel metin her zaman bu sayfadadır ve "Son güncelleme" tarihi değişir.`,
        'Üyeliğinizi dilediğiniz zaman sonlandırabilirsiniz. Süren siparişiniz ya da iade süresi dolmamış satışınız varken hesabınızı kapatamazsınız. Devam eden siparişlerden doğan yükümlülükler üyelik sona erse de geçerliliğini korur.',
      ],
    },
    {
      id: 'uygulanacak-hukuk-ve-iletisim',
      title: 'Uygulanacak hukuk ve iletişim',
      paragraphs: [`Bu koşullar Türkiye Cumhuriyeti hukukuna tabidir. Sorularınız için ${MAIL} adresine yazabilirsiniz.`],
    },
  ],
}

export const PRIVACY: LegalDoc = {
  ...PRIVACY_LINK,
  summary: 'Kişisel verilerinizin nasıl işlendiği ve KVKK kapsamındaki haklarınız',
  highlights: [
    'Yalnız hizmet için gereken veriyi toplarız: ad, soyad, e-posta, ilan içerikleri ve sipariş için teslimat bilgileri.',
    'İlanınızda adınız ve soyadınızın baş harfi görünür; e-postanız hiçbir zaman gösterilmez.',
    'Profil telefonunuzu yalnız siz izin verirseniz ve yalnız giriş yapmış üyeler görür.',
    'Verilerinizi satmaz, reklam amacıyla paylaşmayız.',
  ],
  sections: [
    {
      id: 'veri-sorumlusu',
      title: 'Veri sorumlusu',
      paragraphs: [
        `6698 sayılı Kişisel Verilerin Korunması Kanunu ("KVKK") uyarınca, veri sorumlusu sıfatıyla ${BRAND.name} olarak Platformda işlenen kişisel verileriniz hakkında sizi bilgilendiririz.`,
      ],
    },
    {
      id: 'islenen-veriler',
      title: 'İşlenen kişisel veriler',
      items: [
        { term: 'Kimlik ve iletişim', text: 'ad, soyad, e-posta adresi; profilinizde isteğe bağlı, teslimat adresinizde zorunlu olarak telefon numarası.' },
        { term: 'Müşteri işlem', text: 'ilanlar, ilan fotoğrafları, siparişler, teslimat adresleri, değerlendirmeler, sorular, mesajlar, favoriler ve şikâyetler.' },
        { term: 'Ödeme ve fatura', text: 'kartınızın türü, banka adı ve son dört hanesi, taksit sayısı; kurumsal faturada firma adı, vergi numarası ve vergi dairesi. Kart numaranızın tamamı sunucularımıza gönderilmez.' },
        { term: 'İşlem güvenliği', text: 'şifrenizin geri döndürülemez özeti, oturum kayıtları, giriş yaptığınız cihaz ve tarayıcının türü, IP adresi ve yönetim işlemleri geçmişi.' },
        { term: 'Hukuki işlem', text: 'kabul ettiğiniz Kullanım Koşulları sürümü ve kabul tarihi.' },
      ],
    },
    {
      id: 'isleme-amaclari',
      title: 'İşleme amaçları',
      items: [
        'Üyeliğinizin oluşturulması ve e-posta adresinizin size ait olduğunun doğrulanması',
        'İlan, sipariş ve mesajlaşma hizmetlerinin sunulması',
        'İlanların yayın öncesinde incelenmesi ve kurallara aykırı içeriğin denetlenmesi',
        'Hesap ve Platform güvenliğinin sağlanması, kötüye kullanımın önlenmesi',
        'Yasal yükümlülüklerin yerine getirilmesi ve yetkili kurumların taleplerinin karşılanması',
      ],
    },
    {
      id: 'toplama-yontemi-ve-hukuki-sebepler',
      title: 'Toplama yöntemi ve hukuki sebepler',
      paragraphs: [
        'Verileriniz; kayıt formu, ilan ve sipariş ekranları gibi Platformdaki formlar aracılığıyla elektronik ortamda toplanır.',
        "Verileriniz KVKK'nın 5. maddesindeki şu hukuki sebeplere dayanılarak işlenir: bir sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması (üyelik ve sipariş), hukuki yükümlülüğümüzün yerine getirilmesi ve temel hak ve özgürlüklerinize zarar vermemek kaydıyla meşru menfaatimiz (Platform güvenliği).",
      ],
    },
    {
      id: 'kimler-gorebilir',
      title: 'Kimler görebilir?',
      items: [
        'İlanlarınız herkese açıktır; ilanda yalnız adınız, soyadınızın baş harfi ve üyelik tarihiniz görünür.',
        'Profilinizdeki telefon numarasını yalnız siz izin verirseniz ve yalnız giriş yapmış üyeler görür.',
        'Sipariş verdiğinizde ad, soyad ve teslimat adresiniz yalnız o siparişin satıcısıyla paylaşılır; adresinizdeki telefonu satıcı yalnız sipariş teslim edilene kadar görür.',
        'Sattığınız üründe iade onaylanırsa ürünün gönderilebilmesi için iade adresiniz ve adresteki ad, soyad o siparişin alıcısıyla paylaşılır; telefonunuz paylaşılmaz. Süresinde yanıt vermezseniz varsayılan adresiniz kullanılır.',
        'Şifreniz geri döndürülemez biçimde saklanır; yöneticiler dahil kimse göremez.',
      ],
    },
    {
      id: 'verilerin-aktarilmasi',
      title: 'Verilerin aktarılması',
      paragraphs: [
        "Verileriniz satılmaz ve reklam amacıyla paylaşılmaz. Hizmetin sunulması için gerekli olduğu ölçüde barındırma ve e-posta gönderim hizmeti aldığımız tedarikçilere aktarılabilir; bu tedarikçilerin yurt dışında bulunması hâlinde aktarım KVKK'nın 9. maddesine uygun olarak yapılır. Yasal zorunluluk hâlinde yetkili kamu kurumlarıyla paylaşılabilir.",
      ],
    },
    {
      id: 'saklama-suresi',
      title: 'Saklama süresi',
      paragraphs: [
        'Verileriniz üyeliğiniz süresince saklanır. Üyelik sona erdiğinde, yasal saklama yükümlülükleri (örneğin elektronik ticaret ve vergi mevzuatı) için gereken süre dolunca silinir, yok edilir veya anonim hâle getirilir.',
      ],
    },
    {
      id: 'haklariniz',
      title: 'Haklarınız',
      intro: "KVKK'nın 11. maddesi uyarınca şu haklara sahipsiniz:",
      items: [
        'Kişisel verilerinizin işlenip işlenmediğini öğrenme',
        'Kişisel verileriniz işlenmişse buna ilişkin bilgi talep etme',
        'İşlenme amacını ve bunların amacına uygun kullanılıp kullanılmadığını öğrenme',
        'Yurt içinde veya yurt dışında kişisel verilerinizin aktarıldığı üçüncü kişileri bilme',
        'Eksik veya yanlış işlenmişse bunların düzeltilmesini isteme',
        "KVKK'nın 7. maddesindeki şartlar çerçevesinde silinmesini veya yok edilmesini isteme",
        'Düzeltme, silme veya yok etme işlemlerinin, kişisel verilerin aktarıldığı üçüncü kişilere bildirilmesini isteme',
        'İşlenen verilerin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhinize bir sonucun ortaya çıkmasına itiraz etme',
        'Kanuna aykırı olarak işlenmesi sebebiyle zarara uğramanız hâlinde zararın giderilmesini talep etme',
      ],
    },
    {
      id: 'basvuru',
      title: 'Başvuru',
      paragraphs: [
        `Başvurularınızı Platformda kayıtlı e-posta adresinizden ${MAIL} adresine iletebilirsiniz. Başvurunuz en geç 30 gün içinde ücretsiz olarak sonuçlandırılır.`,
      ],
    },
  ],
}

export const COOKIES: LegalDoc = {
  ...COOKIES_LINK,
  summary: 'Sitede hangi çerezlerin neden kullanıldığı',
  highlights: [
    'Yalnız sitenin çalışması ve hesabınızın güvenliği için zorunlu iki çerez kullanırız.',
    'Reklam, takip veya analiz çerezi kullanmayız; bu yüzden çerez onayı istemeyiz.',
  ],
  sections: [
    {
      id: 'cerez-nedir',
      title: 'Çerez nedir?',
      paragraphs: [
        'Çerez, ziyaret ettiğiniz sitenin tarayıcınıza kaydettiği küçük bir metin dosyasıdır. Site, sonraki isteklerde bu dosyayı okuyarak örneğin oturumunuzun açık olduğunu anlar.',
      ],
    },
    {
      id: 'kullandigimiz-cerezler',
      title: 'Kullandığımız çerezler',
      table: {
        caption: 'Sitede kullanılan çerezler',
        head: ['Ad', 'Tür', 'Amaç', 'Süre'],
        rows: [
          ['sid', 'Zorunlu', 'Giriş yaptığınızı hatırlar; oturumunuzu güvenle sürdürür.', '7 gün veya çıkış yapana kadar'],
          ['did', 'Zorunlu (güvenlik)', 'Daha önce giriş yaptığınız tarayıcıyı tanır; yeni cihaz uyarısı ve giriş denemesi kilidi için kullanılır.', '1 yıl'],
        ],
      },
      after: [
        'Bu çerezler sayfadaki betikler tarafından okunamaz, başka sitelerden gönderilen form isteklerine eklenmez ve site güvenli bağlantıyla (HTTPS) yayındayken yalnız şifreli bağlantı üzerinden gönderilir.',
      ],
    },
    {
      id: 'kullanmadigimiz-cerezler',
      title: 'Kullanmadığımız çerezler',
      paragraphs: [
        'Reklam, sosyal medya, takip ve analiz çerezi kullanmayız; üçüncü taraf çerezi barındırmayız. Zorunlu çerezler için açık rıza gerekmediğinden çerez onay penceresi göstermeyiz. Bu durum değişirse, yeni çerezleri kullanmaya başlamadan önce onayınızı isteriz.',
      ],
    },
    {
      id: 'tarayici-depolamasi',
      title: 'Tarayıcı depolaması',
      paragraphs: [
        'Bazı ekran tercihleri (örneğin yönetim panelindeki görünüm seçimleri) çerez yerine tarayıcınızın yerel depolamasında tutulur ve sunucuya gönderilmez. Giriş yapmadan sepete eklediğiniz ürünler de burada durur; tutarı hesaplamak ve girişte hesabınıza aktarmak için yalnız ürün numarası ve adet gönderilir.',
      ],
    },
    {
      id: 'cerezleri-yonetme',
      title: 'Çerezleri yönetme',
      paragraphs: [
        'Çerezleri tarayıcınızın ayarlarından silebilir veya engelleyebilirsiniz. Oturum çerezini engellerseniz giriş yapamaz, ilan veremez ve sipariş oluşturamazsınız.',
      ],
    },
  ],
}

export const SALES: LegalDoc = {
  ...SALES_LINK,
  summary: 'Sipariş, teslimat, cayma hakkı ve iade',
  highlights: [
    `Satış sözleşmesi satıcı ile sizin aranızda kurulur; ${BRAND.name} süreci izler ve anlaşmazlıkta devreye girer.`,
    'Satıcı siparişi en geç 3 iş günü içinde kargoya verir.',
    'Sıfır ürünlerde teslimden itibaren 14 gün içinde gerekçe göstermeden cayabilirsiniz.',
    'İkinci el ürün kusurlu, ilandaki tanıma aykırı ya da yanlış geldiyse teslimden itibaren 3 gün içinde iade isteyebilirsiniz.',
  ],
  sections: [
    {
      id: 'kapsam',
      title: 'Kapsam',
      paragraphs: [
        "Bu koşullar, Platform üzerinden verilen siparişlerde satıcı ile alıcının hak ve yükümlülüklerini düzenler. Satıcı ticari amaçla satış yapıyorsa 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği'nden doğan haklarınız saklıdır; bu koşullar o hakları daraltmaz.",
      ],
    },
    {
      id: 'siparis-ve-sozlesme',
      title: 'Sipariş ve sözleşme',
      items: [
        'Sipariş vermeden önce ürünün özellikleri, toplam fiyatı ve satıcı bilgisi size gösterilir.',
        'Siparişiniz onaylandığında satış sözleşmesi satıcı ile sizin aranızda kurulur ve sipariş özeti e-posta adresinize gönderilir.',
        'Sipariş anındaki fiyat geçerlidir; sipariş verildikten sonra değiştirilemez.',
      ],
    },
    {
      id: 'kargo-ve-teslimat',
      title: 'Kargo ve teslimat',
      items: [
        'Satıcı siparişi en geç 3 iş günü içinde kargoya verir ve kargo takip bilgisini Platforma girer.',
        'Aynı satıcıdan birlikte aldığınız ürünler tek pakette gönderilir ve kargo ücreti bir kez alınır; ürünlerin ücretleri farklıysa en yükseği geçerlidir.',
        'Satıcı bu süre içinde göndermezse siparişinizi iptal edebilirsiniz. Son günden sonraki 3 iş günü içinde de kargoya verilmeyen sipariş kendiliğinden iptal edilir. İki durumda da ödediğiniz tutarın tamamı iade edilir.',
        "Teslim alırken paketi kontrol edin. Hasarlı paket için kargo görevlisine tutanak tutturun ve durumu Siparişlerim'den bildirin.",
        "Ürünü aldığınızda Siparişlerim'de \"Teslim aldım\"ı işaretlersiniz. İşaretlenmezse paket, kargoya verildiği günden 14 gün sonra teslim edilmiş sayılır.",
        `Paket size ulaşmadıysa bu süre dolmadan Siparişlerim'den "Paket ulaşmadı"yı seçerek bildirirsiniz. Satıcı 3 iş günü içinde paketi yeniden gönderir, tutarı iade eder ya da paketin teslim edildiğini bildirir. Satıcı yanıt vermezse ya da teslim edildiğini bildirirse kararı ${BRAND.name} verir.`,
      ],
    },
    {
      id: 'siparis-iptali',
      title: 'Sipariş iptali',
      items: [
        "Ürün kargoya verilene kadar siparişinizi Siparişlerim'den gerekçe seçerek iptal edebilirsiniz.",
        'Satıcı da stok ya da hasar gibi bir nedenle siparişi kargoya vermeden iptal edebilir; gerekçe size gösterilir.',
        `Satıcıya ulaşılamaması, satıcı hesabının askıya alınması ya da güvenlik incelemesi gibi durumlarda ${BRAND.name} kargoya verilmemiş siparişi iptal edebilir; gerekçe size ve satıcıya gösterilir.`,
        'İptal edilen siparişin tutarının tamamı ödeme yaptığınız karta iade edilir.',
      ],
    },
    {
      id: 'cayma-hakki',
      title: 'Cayma hakkı',
      paragraphs: [
        "Sıfır ürünlerde, ürünü teslim aldığınız günden itibaren 14 gün içinde hiçbir gerekçe göstermeden ve cezai şart ödemeden sözleşmeden cayabilirsiniz. Talebinizi Siparişlerim'den \"Vazgeçtim\" gerekçesiyle iletmeniz yeterlidir. Pakette sıfır ve ikinci el ürün birlikteyse iade süresi 14 gündür; gerekçesiz cayma yalnız sıfır ürünler için seçilebilir. Paketteki bir ürünün iadesi ya da itirazı sürerken öbür ürünlerin süresi durur.",
        'İadeniz onaylanınca ürünü 14 gün içinde satıcıya geri gönderirsiniz. Satıcının belirttiği kargo firmasıyla gönderdiğinizde iade masrafı sizden istenmez. Ürünlerin bir bölümünden cayarsanız o ürünlerin tutarı, tamamından cayarsanız kargo ücreti dahil ödediğiniz tutarın tamamı iade edilir. Satıcı bu tutarı, ürünü kargoya verdiğiniz tarihten itibaren 14 gün içinde iade eder.',
        'Ürünü işleyişine, teknik özelliklerine ve kullanım talimatlarına uygun biçimde denemeniz cayma hakkınızı ortadan kaldırmaz; bu kullanımdan doğan değişiklik ve bozulmalardan sorumlu tutulmazsınız.',
      ],
    },
    {
      id: 'cayma-hakkinin-istisnalari',
      title: 'Cayma hakkının kullanılamadığı ürünler',
      forbidden: true,
      intro: "Mesafeli Sözleşmeler Yönetmeliği'nin 15. maddesine göre şu ürünlerde cayma hakkı yoktur:",
      items: [
        'Kişiye özel olarak hazırlanan veya değiştirilen ürünler',
        'Çabuk bozulabilen veya son kullanma tarihi geçebilecek ürünler',
        'Ambalajı açıldığında iadesi sağlık ve hijyen açısından uygun olmayan ürünler (kozmetik, iç giyim gibi)',
        'Ambalajı açılmış yazılım, dijital içerik, ses ve görüntü kayıtları',
      ],
    },
    {
      id: 'ikinci-el-urunlerde-iade',
      title: 'İkinci el ürünlerde iade',
      paragraphs: [
        'İkinci el ürünlerde ürünün ilanda belirtilen durumu esas alınır; ilanda açıkça yazılan kusurlar iade nedeni sayılmaz.',
        `Ürün kusurlu ya da hasarlı geldiyse, ilandaki tanıma uymuyorsa (farklı model, belirtilmemiş kusur, çalışmayan parça gibi) ya da yanlış ürün geldiyse teslimden itibaren 3 gün içinde Siparişlerim'den iade isteyebilirsiniz. Talep satıcı tarafından kabul edildiğinde ya da ${BRAND.name} incelemesiyle haklı bulunduğunda iade kargo ücreti satıcıya aittir.`,
      ],
    },
    {
      id: 'ayipli-urun',
      title: 'Ayıplı ürün',
      paragraphs: [
        "Satıcı ticari amaçla satış yapıyorsa, ayıplı ürün için 6502 sayılı Kanun'un 11. maddesindeki seçimlik haklarınızı kullanabilirsiniz: sözleşmeden dönme, bedelde indirim, ücretsiz onarım veya ayıpsız benzeriyle değişim.",
      ],
    },
    {
      id: 'iade-nasil-yapilir',
      title: 'İade nasıl yapılır?',
      items: [
        "Siparişlerim'de ilgili paketin \"İade iste\" düğmesine basın, iade edeceğiniz ürünleri, adetlerini ve iade nedenini seçin. İade tutarını istemeden önce görürsünüz.",
        'Satıcı talebinizi 3 iş günü içinde onaylar ya da gerekçesini yazarak reddeder. Bu sürede yanıt vermezse iade kendiliğinden onaylanır.',
        'Onaylanan iadede ürünü 14 gün içinde, siparişinizde yazan adrese ve kargo firmasıyla gönderip takip numarasını girersiniz. İade kargo ücretini satıcı öder. Bu sürede gönderilmeyen ürünün iadesi kapanır.',
        'Satıcı ürünü teslim alınca tutar ödeme yaptığınız karta iade edilir. Satıcı, ürün kargoya verildikten sonraki 10 gün içinde teslim aldığını ya da bir sorun olduğunu bildirmezse tutar kendiliğinden iade edilir.',
        'Reddedilen talep için aşağıdaki Anlaşmazlıklar bölümünde yazılı itiraz yolunu kullanabilirsiniz.',
      ],
    },
    {
      id: 'anlasmazliklar',
      title: 'Anlaşmazlıklar',
      paragraphs: [
        `Satıcı iade talebinizi reddederse, redden itibaren 7 gün içinde Siparişlerim'den bir kez ${BRAND.name}'ya itiraz edebilirsiniz. ${BRAND.name} iki tarafın beyanını inceleyerek en geç 5 iş günü içinde karar verir; bu sürede karar verilmezse itirazınız kabul edilmiş sayılır. Haklı bulunursanız iade onaylanır ve ürünü satıcıya gönderirsiniz.`,
        `Satıcı iade ettiğiniz üründe sorun bildirirse ya da ulaşmayan paketin teslim edildiğini savunursa kararı aynı süre içinde yine ${BRAND.name} verir. Süresinde karar verilmezse tutar size iade edilir. Kararlar ve gerekçeleri iki tarafa da gösterilir.`,
        `Satıcıyla anlaşamadığınız öbür durumlarda ${MAIL} adresinden ${BRAND.name}'ya başvurabilirsiniz; talebiniz incelenir ve iki tarafın da görüşü alınır. Tüketici sıfatıyla, yasal parasal sınırlar içinde Tüketici Hakem Heyeti'ne, sınırın üstünde Tüketici Mahkemesi'ne başvurma hakkınız saklıdır.`,
      ],
    },
  ],
}

export const PRE_INFO: LegalDoc = {
  ...PRE_INFO_LINK,
  summary: 'Siparişten önce satıcı, ürün, fiyat, teslimat ve cayma hakkı bilgileri',
  highlights: [
    'Siparişe özel bilgiler (satıcı, ürün, adet, toplam tutar, teslimat adresi) ödeme adımında bu forma işlenir ve siparişle birlikte e-postanıza gönderilir.',
    'Gösterilen fiyatlara KDV dahildir; kargo ücreti varsa sipariş özetinde ayrıca yazılır.',
    'Sıfır ürünlerde teslimden itibaren 14 gün cayma hakkınız vardır.',
  ],
  sections: [
    {
      id: 'taraflar',
      title: 'Satıcı ve aracı hizmet sağlayıcı',
      paragraphs: [
        `Ürünün satıcısı, ilanı veren üyedir. Satıcının adı ve ticari satıcıysa unvanı, adresi ve iletişim bilgisi sipariş özetinde gösterilir. ${BRAND.name}, 6563 sayılı Elektronik Ticaretin Düzenlenmesi Hakkında Kanun kapsamında aracı hizmet sağlayıcıdır; satış sözleşmesinin tarafı değildir.`,
      ],
    },
    {
      id: 'urun-ve-fiyat',
      title: 'Ürün ve fiyat',
      items: [
        'Ürünün temel nitelikleri, durumu (sıfır veya ikinci el) ve fotoğrafları ilan sayfasında yer alır.',
        'Ürün fiyatı, adet ve toplam tutar vergiler dahil olarak sipariş özetinde gösterilir.',
        'Kargo ücretini alıcı ödüyorsa aynı satıcının ürünleri için bir kez alınır, satıcının ürünlerinin altında ve sipariş özetinde ayrıca yazılır; bunun dışında ek ücret alınmaz.',
      ],
    },
    {
      id: 'odeme-ve-teslimat',
      title: 'Ödeme ve teslimat',
      items: [
        `Ödeme ${BRAND.name} üzerinden kartla yapılır.`,
        'Satıcı siparişi en geç 3 iş günü içinde kargoya verir; tahmini teslim tarihi sipariş özetinde gösterilir.',
        'Ürün, siparişte belirttiğiniz teslimat adresine gönderilir.',
      ],
    },
    {
      id: 'cayma-hakki',
      title: 'Cayma hakkı',
      paragraphs: [
        `Sıfır ürünlerde teslimden itibaren 14 gün içinde gerekçe göstermeden cayabilirsiniz. Cayma hakkının kullanılışı, istisnaları ve ikinci el ürünlerde iade [Satış ve İade Koşulları](/satis-ve-iade)'nda yazılıdır.`,
      ],
    },
    {
      id: 'sikayet-ve-basvuru',
      title: 'Şikâyet ve başvuru',
      paragraphs: [
        `Sorunlarınızı Siparişlerim üzerinden ya da ${MAIL} adresinden iletebilirsiniz. Tüketici sıfatıyla, yasal parasal sınırlar içinde Tüketici Hakem Heyeti'ne, sınırın üstünde Tüketici Mahkemesi'ne başvurabilirsiniz.`,
      ],
    },
  ],
}

export const DISTANCE_SALES: LegalDoc = {
  ...DISTANCE_SALES_LINK,
  summary: 'Satıcı ile alıcı arasında kurulan satış sözleşmesi',
  highlights: [
    `Sözleşme satıcı ile sizin aranızda kurulur; ${BRAND.name} aracı hizmet sağlayıcıdır.`,
    'Siparişi onayladığınızda sözleşme kurulur ve bir örneği e-postanıza gönderilir.',
    'Satıcı ürünü 3 iş günü içinde kargoya verir; vermezse siparişi iptal edebilirsiniz, 3 iş günü daha geçerse sipariş kendiliğinden iptal edilir ve tutar tamamen iade edilir.',
  ],
  sections: [
    {
      id: 'taraflar',
      title: 'Taraflar',
      items: [
        { term: 'Satıcı', text: 'Ürünün ilanını veren üye. Adı (ticari satıcıda unvanı, adresi ve iletişim bilgisi) sipariş özetinde yer alır.' },
        { term: 'Alıcı', text: 'Siparişi veren üye. Adı, teslimat adresi ve e-posta adresi siparişte kayıtlıdır.' },
        { term: 'Aracı hizmet sağlayıcı', text: `${BRAND.name}. Ödemeyi alır, süreci izler ve anlaşmazlıkta devreye girer; sözleşmenin tarafı değildir.` },
      ],
    },
    {
      id: 'konu',
      title: 'Sözleşmenin konusu',
      paragraphs: [
        "Bu sözleşme, alıcının Platform üzerinden sipariş verdiği ürünün satışı ve teslimine ilişkin tarafların hak ve yükümlülüklerini, 6502 sayılı Tüketicinin Korunması Hakkında Kanun ve Mesafeli Sözleşmeler Yönetmeliği'ne uygun olarak düzenler.",
      ],
    },
    {
      id: 'urun-fiyat-odeme',
      title: 'Ürün, fiyat ve ödeme',
      items: [
        'Ürünün nitelikleri, adedi, vergiler dahil fiyatı ve varsa kargo ücreti sipariş özetinde yazılı olduğu gibidir.',
        'Sipariş anındaki fiyat geçerlidir; sipariş verildikten sonra değiştirilemez.',
        `Ödeme ${BRAND.name} üzerinden kartla yapılır.`,
      ],
    },
    {
      id: 'teslimat',
      title: 'Teslimat',
      items: [
        'Satıcı ürünü en geç 3 iş günü içinde kargoya verir ve takip bilgisini Platforma girer.',
        'Satıcı bu sürede göndermezse alıcı siparişi iptal edebilir; son günden sonraki 3 iş günü içinde de gönderilmeyen sipariş kendiliğinden iptal edilir. İki durumda da ödenen tutarın tamamı iade edilir.',
        'Ürün, teslimden önce oluşan kayıp ve hasardan satıcı sorumludur.',
      ],
    },
    {
      id: 'cayma-ve-iade',
      title: 'Cayma hakkı ve iade',
      paragraphs: [
        "Cayma hakkı, istisnaları, iade süreleri ve ayıplı ürün hakları [Satış ve İade Koşulları](/satis-ve-iade)'nda yazıldığı gibidir ve bu sözleşmenin parçasıdır.",
      ],
    },
    {
      id: 'uyusmazlik',
      title: 'Uyuşmazlıklar ve yürürlük',
      paragraphs: [
        "Uyuşmazlıklarda yasal parasal sınırlar içinde Tüketici Hakem Heyeti'ne, sınırın üstünde Tüketici Mahkemesi'ne başvurulabilir.",
        'Sözleşme, alıcının siparişi onaylamasıyla kurulur. Alıcı, Ön Bilgilendirme Formu\'nu okuyup onayladığını kabul eder.',
      ],
    },
  ],
}

/** Sıra legal-links.ts'teki gibi */
export const LEGAL_DOCS = [TERMS, PRIVACY, COOKIES, SALES, PRE_INFO, DISTANCE_SALES]
