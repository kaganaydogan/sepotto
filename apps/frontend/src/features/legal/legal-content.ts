import { LEGAL_VERSION } from '@sepotto/shared'
import { COOKIES_LINK, PRIVACY_LINK, SALES_LINK, TERMS_LINK } from '@/app/layouts/legal-links'
import { BRAND } from '@/lib/brand'

/**
 * Yasal metinlerin sözleri (karar #15, #77). Dört belge: Kullanım Koşulları, Aydınlatma Metni, Çerez Politikası, Satış ve
 * İade Koşulları. Sayfa (legal-pages.tsx) ve Kayıt Ol penceresi (legal-dialog.tsx) aynı metni `LegalArticle` ile gösterir.
 *
 * Metin değişirse `LEGAL_VERSION` (packages/shared/src/legal.ts) ileri alınır: "Son güncelleme" ondan okunur, yeni kayıtlar o
 * sürümü kabul etmiş olarak yazılır. Metinde HTML yok; bağlantı `[görünen yazı](/yol)` biçimindedir, destek adresi kendiliğinden
 * bağlantı olur (legal-article.tsx › RichText). Kural değişirse İlan Ver'deki "İlan kuralları" penceresi (editor-shell.tsx) ve
 * moderatörün inceleme ölçütleri de birlikte güncellenir.
 */

/** "1 Aralık 2026" */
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
        'Üyeliğinizi dilediğiniz zaman sonlandırabilirsiniz. Devam eden siparişlerden doğan yükümlülükler üyelik sona erse de geçerliliğini korur.',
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
    'Yalnız hizmet için gereken veriyi toplarız: ad, soyad, e-posta, isteğe bağlı telefon ve ilan içerikleri.',
    'İlanınızda adınız ve soyadınızın baş harfi görünür; e-postanız hiçbir zaman gösterilmez.',
    'Telefonunuzu yalnız siz izin verirseniz ve yalnız giriş yapmış üyeler görür.',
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
        { term: 'Kimlik ve iletişim', text: 'ad, soyad, e-posta adresi; isteğe bağlı olarak telefon numarası.' },
        { term: 'Müşteri işlem', text: 'ilanlar, ilan fotoğrafları, siparişler, teslimat adresleri, mesajlar, favoriler ve şikâyetler.' },
        { term: 'İşlem güvenliği', text: 'şifrenizin geri döndürülemez özeti, oturum kayıtları, IP adresi ve yönetim işlemleri geçmişi.' },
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
        'Telefon numaranızı yalnız siz izin verirseniz ve yalnız giriş yapmış üyeler görür.',
        'Sipariş verdiğinizde ad, soyad ve teslimat adresiniz yalnız o siparişin satıcısıyla paylaşılır.',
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
    'Yalnız sitenin çalışması için zorunlu olan tek bir oturum çerezi kullanırız.',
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
        rows: [['sid', 'Zorunlu', 'Giriş yaptığınızı hatırlar; oturumunuzu güvenle sürdürür.', '7 gün veya çıkış yapana kadar']],
      },
      after: [
        'Bu çerez sayfadaki betikler tarafından okunamaz, başka sitelerden gönderilen form isteklerine eklenmez ve site güvenli bağlantıyla (HTTPS) yayındayken yalnız şifreli bağlantı üzerinden gönderilir.',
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
        'Bazı ekran tercihleri (örneğin yönetim panelindeki görünüm seçimleri) çerez yerine tarayıcınızın yerel depolamasında tutulur. Bu bilgiler sunucuya gönderilmez ve kişisel veri içermez.',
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
    'Sıfır ürünlerde ve ticari satıcıdan alınan her üründe teslimden itibaren 14 gün içinde gerekçe göstermeden cayabilirsiniz.',
    'Bireysel satıcının ikinci el ürünü ilandaki tanıma uymuyorsa 3 gün içinde iade edebilirsiniz.',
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
        'Satıcı bu süre içinde göndermezse sipariş iptal edilebilir ve ödediğiniz tutarın tamamı iade edilir.',
        "Teslim alırken paketi kontrol edin. Hasarlı paket için kargo görevlisine tutanak tutturun ve durumu Siparişlerim'den bildirin.",
      ],
    },
    {
      id: 'cayma-hakki',
      title: 'Cayma hakkı',
      paragraphs: [
        'Sıfır ürünlerde ve ticari amaçla satış yapan satıcıdan alınan her üründe (ikinci el dahil), ürünü teslim aldığınız günden itibaren 14 gün içinde hiçbir gerekçe göstermeden ve cezai şart ödemeden sözleşmeden cayabilirsiniz. Talebinizi Siparişlerim üzerinden iletmeniz yeterlidir.',
        'Ürünü, cayma bildiriminizi gönderdiğiniz tarihten itibaren 14 gün içinde satıcıya geri gönderirsiniz. Satıcının belirttiği kargo firmasıyla gönderdiğinizde iade masrafı sizden istenmez. Satıcı, cayma bildiriminin kendisine ulaştığı tarihten itibaren 14 gün içinde ödediğiniz tutarın tamamını iade eder.',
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
      title: 'Bireysel satıcının ikinci el ürünlerinde iade',
      paragraphs: [
        'Ticari amaçla satış yapmayan bireysel satıcıların ikinci el ürünlerinde ürünün ilanda belirtilen durumu esas alınır; ilanda açıkça yazılan kusurlar iade nedeni sayılmaz.',
        `Ürün ilandaki tanıma uymuyorsa (farklı model, belirtilmemiş kusur, çalışmayan parça gibi) teslimden itibaren 3 gün içinde Siparişlerim'den fotoğraflarla birlikte iade talebi oluşturabilirsiniz. Talep satıcı tarafından kabul edildiğinde ya da ${BRAND.name} incelemesiyle haklı bulunduğunda iade kargo ücreti satıcıya aittir.`,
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
        "Siparişlerim'de ilgili siparişi açın ve iade talebi oluşturun.",
        'İade nedenini seçin; gerekiyorsa fotoğraf ekleyin.',
        'Ürünü, size verilen iade bilgisiyle satıcıya gönderin; mümkünse orijinal ambalajını kullanın.',
        'Satıcı ürünü teslim alınca iadeyi onaylar; tutar ödeme yaptığınız yönteme iade edilir.',
      ],
    },
    {
      id: 'anlasmazliklar',
      title: 'Anlaşmazlıklar',
      paragraphs: [
        `Satıcıyla anlaşamadığınız durumlarda ${MAIL} adresinden ${BRAND.name}'ya başvurabilirsiniz; talebiniz incelenir ve iki tarafın da görüşü alınır. Tüketici sıfatıyla, yasal parasal sınırlar içinde Tüketici Hakem Heyeti'ne, sınırın üstünde Tüketici Mahkemesi'ne başvurma hakkınız saklıdır.`,
      ],
    },
  ],
}

/** Sıra legal-links.ts'teki gibi */
export const LEGAL_DOCS = [TERMS, PRIVACY, COOKIES, SALES]
