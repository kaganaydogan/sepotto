# Karar tablosu

Sepotto'nun iş kuralları ve tasarım kararları, kısaca. Kod yorumlarındaki "karar #N" bu tablodaki numaradır.
Sonradan değişen kararlar bugünkü hâliyle yazılıdır.

| # | Konu | Karar |
|---|---|---|
| 1 | Üyelik | Her e-postayla üye olunur, e-posta doğrulanır (#62) |
| 2 | E-posta alan adı | Kısıtlama yok; istenirse `ALLOWED_EMAIL_DOMAINS` ile yalnız belirli alan adları kabul edilir |
| 3 | Kategoriler | Elektronik, Ev ve Yaşam, Moda, Spor ve Outdoor, Diğer. Vasıta ve Emlak sepetli satışa uymadığı için pasif |
| 4 | Yasaklı ilanlar | İlaç ve tıbbi malzeme, silah, kişisel ya da gizli bilgi, kişiye ait olmayan ürün |
| 5 | Onay | Her yeni ilan moderatör onayından geçer |
| 6 | Yayındaki ilanın düzenlenmesi | İçerik değişikliği (fiyat dahil) yeniden onaya düşer (#49) |
| 7 | Konum | İlan 81 il listesinden bir şehirle verilir; ilçe sorulmaz |
| 8 | İlan süresi | Süresiz |
| 9 | Reddedilen kayıt | Aynı e-postayla yeniden başvurulamaz; kayıt ekranı bunu söylemez, adresin sahibine e-posta gider (#107) |
| 10 | Kapanan ilanın mesajları | Eski mesajlar okunur, yeni mesaj gönderilemez (siparişi olan alıcı dışında, #88) |
| 11 | Şikâyetin sonucu | Şikâyet edene yalnız incelendiği bildirilir, gerekçe gitmez |
| 12 | Satıcı özeti | Ad ve soyadın baş harfi, üyelik tarihi; telefon yalnız satıcı izin verirse |
| 13 | Saklama süresi | Aydınlatma Metni'ndeki "Saklama süresi" bölümüne göre |
| 14 | Fotoğraf sınırı | En çok 8 adet, 5 MB, JPEG / PNG / WEBP; yönetim ekranından değişir (#94) |
| 15 | Yasal metinler | Tek yerde durur, sayfa ve kayıt penceresi aynı metni gösterir; metin değişince sürümü ilerler (#77) |
| 16 | Şifre kuralı | En az 8 karakter, en az bir harf ve bir rakam; çok yaygın şifreler kabul edilmez |
| 17 | Giriş denemesi | Art arda 5 hatalı denemede 15 dakika kilit; ayrıca IP başına istek sınırı (#107) |
| 18 | Oturum | 7 gün; çıkışta ve askıda hemen kapanır |
| 19 | Kullanıcı yönetimi | En az yetki ilkesi: herkes yalnız işinin gerektirdiği ekranı görür (#104) |
| 20 | Hesap durumları | Doğrulama bekliyor, Aktif, Askıda, Donduruldu, Reddedildi, Silindi. Tanımlı geçişler dışında durum değişmez; aynı anda işlem yapan ikinci yönetici uyarı alır |
| 21 | Korunan hesaplar | Yönetici kendi hesabına işlem yapamaz, başka bir yöneticiyi askıya alamaz: sistem yöneticisiz kalmaz |
| 22 | Gerekçe | Hesap reddinde ve askıda zorunlu; yalnız yönetimde ve işlem geçmişinde görünür |
| 23 | Askının etkisi | Bütün oturumlar kapanır, ilanlar listelerden kalkar, mesaj gönderilemez |
| 24 | İşlem geçmişi | Kim, ne zaman, neyi, neden yaptı. Kayıtların değişmezliğini veritabanı sağlar |
| 25 | Dondurma ve silme | Dondurmayı üye kendisi yapar; silme talebini yönetim uygular ya da gerekçeyle reddeder (#91) |
| 26 | Şifre yenileme bağlantısı | 30 dakika geçerli, tek kullanımlık; veritabanında yalnız özeti durur, adresin `#` sonrasında olduğu için sunucu kayıtlarına düşmez |
| 27 | Şifre yenileme isteği | Hesap başına dakikada en çok bir e-posta, ayrıca IP başına istek sınırı |
| 28 | Kimin şifresi yenilenir | Aktif, doğrulama bekleyen ve dondurulmuş hesabın. Ekrandaki yanıt her durumda aynıdır |
| 29 | Şifre yenilenince | Bütün oturumlar kapanır, hesap sahibine haber e-postası gider |
| 30 | Kategori yönetimi | Kategori yetkisi olan ekip üyesi yapar (#104) |
| 31 | Kategori yapısı | İki seviye: ana kategori ve alt kategori. İlan alt kategoriye bağlanır |
| 32 | Pasif kategori | Silinmez; yeni ilanda seçilemez, içindeki ilanlar kategori yeniden açılana kadar listelenmez |
| 33 | Kategoriye özel alanlar | Metin, sayı, seçenek listesi, evet / hayır. Alanın türü sonradan değişmez: eski ilanların değeri bozulmaz |
| 34 | Kategori sırası | Yukarı / aşağı düğmeleriyle; klavye ve dokunmatik ekranda da çalışır |
| 35 | Kategori işlemleri | Eski ve yeni değeriyle işlem geçmişine yazılır |
| 36 | Site iskeleti | Üst menü, mobil menü ve alt bilgi ortaktır; arama adresi paylaşılabilir (`/ilanlar?q=…&kategori=…`). Durum renkleri tasarım değişkenlerinden gelir |
| 37 | Taslak ve onaya gönderme | Eksik form taslak olarak kaydedilir; zorunlu alanlar yalnız onaya gönderirken istenir |
| 38 | Çift tıklama | Formun tek seferlik anahtarı vardır: aynı istek ikinci taslak ya da ikinci başvuru açmaz |
| 39 | Fotoğraf işleme | Tür içeriğe bakılarak belirlenir; her fotoğraf yeniden kodlanır, konum bilgisi silinir |
| 40 | Fotoğraf erişimi | Klasör olarak sunulmaz; izin her istekte denetlenir. Yayında olmayan ilanın fotoğrafı "yok" görünür |
| 41 | İlan kararı | Yetkili, kendi ilanı hakkında karar veremez; taslak ve silinmiş ilan yönetimde görünmez |
| 42 | Kararın sürümü | Karar, incelenen sürüme verilir: ilan bu arada değiştiyse geçmez, güncel hâli gösterilir |
| 43 | Ret ve kaldırma | Ret düzeltilebilir, kaldırma kesindir. İkisinin gerekçesi ilan sahibine gösterilir |
| 44 | Onay kuyruğu | İlk gönderilen en üstte; bekleme uzadıkça renkle öne çıkar |
| 45 | İlanlarım | Üye yalnız kendi ilanlarını görür; arama, sekme ve sayfa adreste kalır |
| 46 | Sahibinin işlemleri | Pasife al, yeniden yayına al (yeniden onaydan geçer), tamamlandı, sil. Geçişler tek durum makinesinden okunur |
| 47 | İlan silme | Her ekrandan kalkar, kaydı ve geçmişi kalır; fotoğrafları kimseye gösterilmez |
| 48 | Eşzamanlı işlem | Durum, okunan hâliyle birlikte koşullu yazılır: iki istekten yalnız biri geçer |
| 49 | Yayındaki ilanı düzenleme | Kaydedilene kadar yayındaki ilan değişmez; içerik, fotoğraf ve onaya gönderme tek işlemde yazılır |
| 50 | Arayüz testleri | Gerçek tarayıcıda, kendi sunucusu ve kendi verisiyle koşar; güvenlik sınırları test için gevşetilmez |
| 51 | İstek sınırları | Uç başına IP'den dakikada 120; bir sayfada çok sayıda istendiği için ilan fotoğraflarında 600 |
| 52 | İlan Ara | Yalnız yayında, sahibi aktif, kategorisi açık ve stoğu olan ilan çıkar. Kural sunucuda tek yerdedir |
| 53 | İlan sayfası | Kısa, paylaşılabilir adres (`/ilan/<no>`); aramayla aynı görünürlük kuralı |
| 54 | Testte e-posta | Test sunucusu e-postayı göndermez, klasöre yazar; bu ayar yalnız yerel adreste geçerlidir |
| 55 | Önbellek | Ana sayfa listeyi her açılışta sunucuya sorar; kullanıcı değişince açık sayfa baştan kurulur |
| 56 | Kişisel uçlar | Adreste ve gövdede kullanıcı kimliği yoktur, her zaman oturumdaki kişi okunur ve yazılır |
| 57 | Sunucunun dinlediği adres | Yalnız kendi bilgisayarı; dışarıya ters proxy üzerinden açılır |
| 58 | Sayfa genişliği | Geniş ekranda iki yanda boşluk kalır; küçük ekranda bütün genişlik kullanılır |
| 59 | Yasal sayfalar | #77 ile yenilendi |
| 60 | Giriş ekranları arası geçiş | Tarayıcının kendi geçiş özelliğiyle, ek kütüphane olmadan |
| 61 | Üst menü | Tek satır; her hedefin tek yeri vardır |
| 62 | E-posta doğrulama | Bağlantı ve kayıttaki şifre birlikte istenir: başkasının adresiyle açılan hesap, adresin sahibi tıkladı diye etkinleşmez |
| 63 | Girişsiz vitrin | Ana sayfa, arama, ilan ve kategoriler herkese açık; ilan vermek ve kişisel sayfalar giriş ister. Satıcının telefonu misafire gösterilmez |
| 64 | Satış yolu | Üyeden üyeye pazaryeri, tek yol sepet ve sipariş: iki ayrı satın alma yolu kullanıcıyı şaşırtır |
| 65 | E-posta gönderimi | Yalnız şifreli bağlantıyla; ayarlar depoya girmez |
| 66 | Marka | Sepotto, "Güvenle al, kolayca sat"; petrol yeşili ve sarı. Metin renkleri okunurluk sınırına göre seçildi |
| 67 | Ana sayfa | Fotoğraf öndedir; gerçek verisi olmayan sayı ve rozet gösterilmez |
| 68 | Telefonda alt çubuk | Ana sayfa, Kategoriler, İlan Ver, Favoriler, Hesabım: başparmağın eriştiği yerde |
| 69 | İlanın ortak alanları | Ürün durumu, marka, şehir, stok. Fiyat yalnız TL. Stok içerik sayılmaz, değişince yeniden onaya düşmez |
| 70 | İlan Ver | Üç adımlı odak ekranı: canlı önizleme, kendiliğinden kayıt, fiyat ve fotoğraf yardımı |
| 71 | Arama ekranı | Her seçeneğin yanında kalacak ilan sayısı yazar, sonuç getirmeyecek seçenek sönüktür; sayılar sunucuda hesaplanır |
| 72 | Test verisi | Testler ayrı veritabanı ve ayrı klasör kullanır; hedef doğrulanmadan hiçbir şey yazılmaz |
| 73 | İçerik sürümü | Taslak kaydı okunan sürümü taşır: iki sekme birbirinin yazdığını ezmez. Sunucu günlüğünde sorgu değerleri ve sırlar maskelenir |
| 74 | İlan sayfası tasarımı | Fotoğraflar kesilmeden, kendi oranında; satın alma alanı kayarken yerinde kalır |
| 75 | İlan inceleme ekranı | Otomatik ön denetim, tek karar bölmesi, karardan sonra sıradaki ilan |
| 76 | Satış şeridi ve alt bilgi | Kategori önerisi İlan Ver ile aynı motordan gelir |
| 77 | Yasal belgeler | Kullanım Koşulları, Aydınlatma Metni, Çerez Politikası, Satış ve İade Koşulları. Kabul edilen sürüm ve zamanı saklanır |
| 78 | Yönetimde koyu tema | Yalnız yönetim alanında; site açık temada kalır |
| 79 | Favoriler | Hesaba bağlı; fiyat düşüşü eklenme anındaki fiyata göre gösterilir |
| 80 | Yönetim görünümü | #105 ile yenilendi |
| 81 | Kargo, fatura, garanti, taksit | İlanda belirtilir. Telefon gibi taksidi yasak ürünlerde taksit gösterilmez |
| 82 | Soru ve cevap | Herkese açık; soranın adı gösterilmez, cevap bir kez verilir |
| 83 | Sepet | Üyede sunucuda, misafirde tarayıcıda; girişte birleşir. Fiyat sepette saklanmaz, her açılışta güncel fiyat okunur |
| 84 | Ödeme | Yalnız test kartı; kart bilgisi tarayıcıdan çıkmaz. Sipariş tek işlemde yazılır: fiyat ve stok kilit altında yeniden okunur, tutar değiştiyse sipariş oluşmaz |
| 85 | Logo | İki halkalı simge ve "sepotto" yazısı; ana sayfada kısa açılış hareketi |
| 86 | Sipariş ve iade | Alındı, Hazırlanıyor, Kargoda, Teslim edildi; iptal ve iade gerekçeli. Sıfır üründe 14, ikinci elde 3 gün iade süresi; süresi dolan adımlar kendiliğinden ilerler. Stok yalnız iptalde ve ürün satıcıda duruyorsa geri gelir; iadede satıcı ürünü teslim alırken seçer (#124). Satıcı alıcının telefonunu teslime kadar görür |
| 87 | Değerlendirme | Yalnız teslim alan alıcı, her ürün için bir kez. Satıcı bir kez yanıtlar; değerlendirme sonradan değişirse yanıtını yenileyebilir |
| 88 | Mesajlar | Konuşma bir ilana ve iki kişiye bağlıdır; şikâyet edilmedikçe başka kimse göremez. Engelleme ve kişiye özel silme vardır. Kişi araması yalnız görünen ada bakar (ad ve soyadın baş harfi) |
| 89 | Şikâyetler | İlan, değerlendirme, soru (#128) ve konuşma şikâyet edilir. Yetkili, tarafı olduğu şikâyete karar veremez |
| 90 | Bildirimler | Olayla aynı işlemde yazılır; mesaj metni ve gerekçe içermez, tıklanınca hedef yeniden denetlenir |
| 91 | Hesabım | Bilgiler, oturumlar, bildirim tercihleri, verilerini indirme, dondurma, silme. Süren sipariş ya da iade süresi dolmamış satış varken hesap kapatılamaz |
| 92 | Sipariş yönetimi ve itiraz | Reddedilen iadeye bir kez itiraz edilir. Yönetici taraf olduğu siparişe dokunamaz |
| 93 | Hassas işlemler | Son 15 dakikada şifresi yeniden doğrulanmış oturum ister |
| 94 | Roller, ayarlar, raporlar | Rol değişikliği gerekçe ve şifre ister. Rapordaki her sayı, aynı süzgeçle açılan listeyle tutar |
| 95 | Hesap korumaları | Şifre değişince bekleyen e-posta değişikliği düşer; silinen üyenin adı işlem geçmişinden de çıkar |
| 96 | Gizlilik ve taraflık | Şikâyet edilen yetkili, şikâyet edeni görmez. Gönderilemeyen bildirim e-postası artan aralıklarla yeniden denenir |
| 97 | Tema geçişi | Renkler tek seferde değişir, yalnız saydamlık canlandırılır: ekran takılmaz |
| 98 | Giriş ekranları | Tam ekran, fotoğraf ve form yan yana; yaygın ekran boylarında kaydırmadan sığar |
| 99 | Tanıtım filmi | Kendi oynamaz, kaydırdıkça ilerler; düğmeye basılana kadar hiçbir dosyası inmez |
| 100 | Bildirimler sayfası | Konulara göre sekmeler, güne göre gruplu liste |
| 101 | Kapanan ilanın fotoğrafı | Ürünü satın alan, kapağını kendi siparişinde görmeye devam eder; başka kimseye açılmaz |
| 102 | Otomatik kontrol | Her gönderimde tip, lint, birim ve sunucu testleri, derleme, paket açığı taraması; `main`'de bütün arayüz testleri. İş akışında gizli değer yok, yetki yalnız okuma |
| 103 | Sıfırdan kurulum | Bütün migration'lar her kontrolde boş veritabanında denenir |
| 104 | Yetkiler | 9 alanda 25 yetki: rolün yetkileri ve kişiye özel, süreli ek yetkiler. İşaretsiz yönetim ucu kapalıdır; yetki her istekte okunur |
| 105 | Yönetim paneli | Bitişik bölmeler, tek iş kuyruğu, tek karar bölmesi. Açık oturumlar buradan kapatılır |
| 106 | Canlı koruması | Canlı veritabanında silme ve örnek veri komutları çalışmaz; eksik ayarla sunucu açılmaz |
| 107 | Hesap gizliliği ve kilit | Kayıt ekranı kimin üye olduğunu söylemez. Tanınan cihazın denemeleri ayrı sayılır: başkası hesap sahibini kilitleyemez |
| 108 | Kayıt ve yükleme sınırları | Gönderilmeyen alan kayıtlı hâliyle kalır; yayına çıkmamış ilan sayısı ve fotoğraf yükleme sınırlıdır |
| 109 | İçerik güvenlik kuralı | Tarayıcı yalnız sitenin kendi dosyalarını çalıştırır; bütün arayüz testleri bu kural açıkken koşar |
| 110 | İki adımlı giriş | Canlıda her ekip hesabına zorunlu. Kod girilene kadar oturum iş yapamaz; anahtarlar şifreli, yedek kodların yalnız özeti saklanır |
| 111 | Görseller ve lisanslar | Her fotoğrafın kaynağı kayıtlıdır; paketlerin lisans metinleri `/lisanslar` sayfasında |
| 112 | Tanıtım verisi | Ekran görüntüleri yalnız örnek veri içeren ayrı bir veritabanından alınır |
| 113 | Veritabanı kullanıcısı | Site, tablo değiştiremeyen ve işlem geçmişini silemeyen kısıtlı bir kullanıcıyla bağlanır |
| 114 | Yedek | Veritabanı ve fotoğraflar birlikte alınır; dönen verinin yedekle aynı olduğu denetlenir |
| 115 | Hata uyarısı | Beklenmeyen hatalar artınca sorumluya e-posta gider; e-postada kişisel bilgi yoktur |
| 116 | HTTPS | Caddy: sertifikayı kendisi alır ve yeniler |
| 117 | Hız ve erişilebilirlik | 100 bin ilanla ölçüldü; ekranlar WCAG 2.2 AA'ya göre tarandı, satın alma yalnız klavyeyle tamamlanır |
| 118 | Örnek hesaplar | Şifreleri depoda yazmaz; kurulumda `.env`'den okunur ya da rastgele üretilir |
| 119 | API belgesi | Belge koddan saparsa test kırılır |
| 120 | Sistem kullanıcıları | Site ve bakım komutları ayrı kullanıcılarla çalışır; günlüklere arama metni yazılmaz |
| 121 | Hitap | Site üyeye "siz" der; düğmeler kısa emir kipindedir |
| 122 | Ayrılmış adlar | Üye, adında site adını ya da "destek", "yönetici", "moderatör" gibi görev adlarını kullanamaz |
| 123 | Aramada harfler | Türkçe büyük ve küçük harf eşleşmesi veritabanının dil ayarına bırakılmaz |
| 124 | Ürün seçerek iade | Alıcı paketten ürün ve adet seçer. Satıcı 3 iş günü içinde onaylar (yanıtsız kalırsa kendiliğinden onaylanır), iade adresini ve ücretini kendisinin ödediği kargo firmasını belirtir; alıcı 14 gün içinde gönderir. Tutar satıcı ürünü teslim alınca, en geç kargodan 10 gün sonra ödenir. Kargo ücreti paketin tamamı dönünce iade edilir. Üründe sorun varsa kararı yönetici verir. Bir ürünün iadesi ya da itirazı sürerken paketteki öbür ürünlerin süresi durur |
| 125 | Ulaşmayan paket | Alıcı kargodaki paketi bildirir, kendiliğinden teslim durur. Satıcı 3 iş günü içinde yeniden gönderir, tutarı iade eder ya da teslim edildiğini bildirir; son durumda ve yanıtsız kalırsa kararı yönetici verir. 5 iş günü karar verilmezse tutar alıcıya iade edilir |
| 126 | Kargo ücreti | Aynı satıcının ürünleri tek pakette gider; ücret satıcı başına bir kez, en yüksek olanı alınır |
| 127 | Soruyu geri çekme | Soran, cevaplanmamış sorusunu geri çekebilir; soru satıcının kutusundan kalkar. Geri çekilen soru saatlik soru sınırında sayılır |
| 128 | Soru şikâyeti | Yayımlanmış soru şikâyet edilebilir. Kararı ilanın sahibi olmayan yetkili verir; işlem yapılırsa soru yayından kalkar |
| 129 | Yönetimde toplu işlem | En çok 20 ilan ya da şikâyet birlikte karara bağlanır. Her kayıt ayrı işlenir ve işlem geçmişine ayrı yazılır; uygun olmayan kayıt değişmez, nedeni gösterilir |
| 130 | Sabit satın alma çubuğu | Telefon ve tablette ilan sayfasındaki "Sepete ekle" yukarıda kalınca fiyat ve düğme ekranın altında durur, alt menünün yerini alır; sayfada seçilen adedi ekler |
| 131 | İlanda iletişim bilgisi uyarısı | Başlık, marka, metin özellikleri ya da açıklamada telefon veya e-posta görünürse satıcı yazarken ve önizlemede uyarılır. Gönderme engellenmez; kararı moderatör verir |
| 132 | Telefonda kapsül menü | Alt menü ekranın kenarlarından ayrık, yüzen bir kapsüldür; seçili öğenin zemini sayfa değişince yeni öğeye kayar. Sayfa sonu, bildirimler ve kendi alt çubuğu olan sayfalar aynı ölçüyü (`--bottom-nav-space`) kullanır |
